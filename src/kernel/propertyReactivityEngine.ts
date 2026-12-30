/**
 * 四层反应漏斗前端确定性引擎（Layer 0–3，纯本地毫秒级，零 O(N²) 查表）：
 * - Layer 0: O(N) 单分子物理化学属性提取（E°、pKa、水敏水解、官能团亲核/亲电中心、离子溶解度、溶剂推荐）
 * - Layer 1: 守恒型 Top-K 弯箭头电子流建议器 + 常见小分子副产物自动配平器
 * - Layer 2: Bell–Evans–Polanyi (BEP) + Eyring 动力学能垒 ΔG‡ 估算
 * - Layer 3: 三级确定度输出（high / competing / out_of_domain）
 */

import { analyzeGraphLocal, cloneGraph, computeSummary, elementByNum } from './localKernel';
import { isAnhydrousNeat, resolveMediumState } from './mediumState';
import { evaluateNernstAcidRedox } from './inorganicRedoxEngine';
import type { CanvasNode, ChemGraph } from './types';
import type { SandboxSolvent } from './universalReactionSandbox';
import { INSOLUBLE_ION_PAIRS } from './ionicSolubilityRules';
import {
  buildStandardSmallGraph,
  buildFullIonPairGraph,
  buildIonicPrecipitationProducts,
  buildEnhancedProtonTransferProducts,
  buildAcylSubstitutionProducts,
  buildSn2Products,
  buildAlkeneAdditionProducts,
  buildCarbonylReductionProducts,
  buildSelectiveAlcoholOxidationProducts,
  buildCarbonylAdditionProducts,
  buildDielsAlderProducts,
  buildMichaelAdditionProducts,
  hasIsocyanateGroup,
  buildIsocyanateAdditionProducts,
  buildVilsmeierAmideActivationProducts,
  buildInorganicHalideHydrolysisProducts,
  buildHydrideQuenchProducts,
  buildAromaticSulfonationProducts,
  buildAromaticHalogenationProducts,
  buildInorganicRedoxProducts,
  buildAlkeneEpoxidationProducts,
  buildGrignardAdditionProducts,
  buildComplexHydrideReductionProducts,
  buildHalogenAzideProducts,
  buildThermalDecarboxylationProducts,
} from './productGraphRewriter';

export interface ReactiveSiteLocal {
  atomId: number;
  atomicNum: number;
  role: string;
  score: number;
  rationale: string;
  displayLabel?: string;
}

export interface HuckelRingReport {
  atomIds: number[];
  ringSize: number;
  piElectrons: number;
  classification: 'aromatic' | 'antiaromatic' | 'nonaromatic';
  ruleLabel: string;
}

export interface HmoFmoReport {
  piAtomIds: number[];
  piElectrons: number;
  /** 以 |β| 为单位的相对能级：数值越小（越负）能量越高；HOMO-LUMO 能隙 = homoEnergyBeta - lumoEnergyBeta */
  homoEnergyBeta: number;
  lumoEnergyBeta: number;
  homoLumoGapBeta: number;
  homoCoeffsSq: Record<number, number>;
  lumoCoeffsSq: Record<number, number>;
  topHomoAtomId: number | null;
  topLumoAtomId: number | null;
}

export interface SpeciesReactivityProfileLocal {
  id: string;
  title: string;
  formula: string;
  heavyAtoms: number;
  carbonCount: number;
  oxidantE0V: number | null;
  reductantE0V: number | null;
  pkaAcid: number | null;
  pkaConjAcid: number | null;
  waterSensitiveHalide: boolean;
  containsProticOrWater: boolean;
  isWater: boolean;
  isStrongHydride: boolean;
  isHydrideDonor: boolean;
  isRadical: boolean;
  isEtherSolvent: boolean;
  isInertSolvent: boolean;
  isStandardSolvent: boolean;
  isStericallyHinderedBase: boolean;
  isCarbodiimide: boolean;
  isLewisAcid: boolean;
  isLewisBase: boolean;
  isStrongOxidant: boolean;
  isStrainedAnhydride: boolean;
  isFlammableHydrocarbon: boolean;
  isDioxygen: boolean;
  isDihydrogen: boolean;
  isDinitrogen: boolean;
  isIonicSalt: boolean;
  isAzide: boolean;
  isCyanideOrSulfide: boolean;
  isPolarizableHalogenElectrophile: boolean;
  isPseudohalideNucleophile: boolean;
  isStrongAcid: boolean;
  isOrganicSubstrate: boolean;
  isAcylHalide: boolean;
  isAnhydride: boolean;
  isAcylNucleophile: boolean;
  hasAlcoholOh: boolean;
  acylNucleophileStrength: 'strong' | 'alcohol' | 'phenol_aniline' | null;
  isAcylationCatalyst: boolean;
  hasSn2AlkylHalide: boolean;
  sn2LeavingHalogenZ: number | null;
  isSn2Nucleophile: boolean;
  sn2NuHalogenZ: number | null;
  hasNonAromaticAlkene: boolean;
  isAlkeneElectrophile: boolean;
  isPeroxyacid: boolean;
  hasAldehydeOrKetone: boolean;
  isCarbonylNucleophile: boolean;
  isGrignardReagent: boolean;
  cations: string[];
  anions: string[];
  huckelRings: HuckelRingReport[];
  hasAromaticRing: boolean;
  hasAntiaromaticRing: boolean;
  hasConjugatedDiene: boolean;
  hasEnoneDienophile: boolean;
  isSoftConjugateNucleophile: boolean;
  fmo: HmoFmoReport | null;
  donorSites: ReactiveSiteLocal[];
  acceptorSites: ReactiveSiteLocal[];
}

export interface KineticAssessmentLocal {
  reactionClass: string;
  deltaGKjMol: number;
  deltaGDaggerKjMol: number;
  /** Eyring 半衰期数值（秒）；用于观察窗比较，不要求调用方解析标签字符串 */
  halfLifeSeconds?: number | null;
  tempK: number;
  halfLifeLabel: string;
  kineticVerdict: 'instantaneous' | 'room_temp_feasible' | 'needs_heating_or_catalyst' | 'kinetically_blocked';
}

export interface CurvedArrowSuggestionLocal {
  fromTitle: string;
  fromAtomId: number;
  toTitle: string;
  toAtomId: number;
  arrowKind: 'lone_pair_attack' | 'pi_attack' | 'proton_transfer';
  score: number;
  atomConserved: true;
  rationale: string;
}

/** 一阶段（Layer 0）直接给出的产物/副产物结构描述，让结果能落到画布卡片而无需依赖 ReactionT5 */
export interface PathwayProductSpec {
  /** 产物 SMILES（可选；与 graph 二选一，graph 优先） */
  smiles?: string;
  /** 产物分子图（同步构造，沙盒可直接落成节点） */
  graph?: ChemGraph;
  title: string;
  /** 计量系数（相对反应物最简整数比） */
  coeff: number;
  /** 是否为副产物（画布上标注为副产物） */
  isByproduct?: boolean;
  /** 说明文字（如离去基团、气体符号） */
  notes?: string;
  /** 可选角色徽标（如 LewisAcid / 极易爆 · 仅限原位），写入画布卡片时优先继承 */
  spinLabel?: string;
}

export interface PropertyPathwayLocal {
  title: string;
  reactionClass: string;
  severity: 'info' | 'warning' | 'danger';
  confidenceTier: 'high' | 'competing' | 'out_of_domain';
  summary: string;
  deltaGKjMol: number | null;
  kinetics: KineticAssessmentLocal | null;
  /**
   * 守恒配平的产物/副产物清单（一阶段可落地用）。
   * 只有当一阶段能给出完整守恒的产物集合时才填写；为空则退回到
   * 文字提示 / 手动推演 / ReactionT5。
   */
  products?: PathwayProductSpec[];
  /** 反应物的计量系数（与输入节点顺序对应）；缺省视为全部 1 */
  reactantCoeffs?: number[];
  /** 配平方程式的文字形式（如 "PCl3 + 2 HNO3 -> POCl3 + 2 NO2 + H2O"） */
  balancedEquation?: string;
  /** 当同锅存在惰性旁观者时，显式指定真正参与该基元步骤的反应物节点 ID */
  participatingNodeIds?: string[];
  /** 仅起催化作用（反应前后不被消耗）的节点 ID */
  catalystIds?: string[];
  /** 原位活化前置步骤（如 2 Fe + 3 Br₂ → 2 FeBr₃），生成的活性催化剂自动挂入主反应催化位 */
  precatalystStep?: {
    title: string;
    stepLabel: string;
    reagentsText: string;
    reactantNodeIds: string[];
    reactantCoeffs: number[];
    product: PathwayProductSpec;
    productCoeff: number;
  };
  /** 当反应介质（如 water / protic_alcohol）提供质子/氧且未作为画布独立节点存在时，供原子守恒校验补入溶剂分子图 */
  implicitSolventGraphs?: ChemGraph[];
}

export interface SolventRecommendation {
  solvent: SandboxSolvent;
  label: string;
  reason: string;
  avoidSolvents: SandboxSolvent[];
  alternatives?: Array<{ solvent: SandboxSolvent; label: string }>;
  safetyWarnings?: string[];
}

export interface Stage1GateVerdict {
  kind: 'inert_solvent_mix' | 'polarity_mismatch' | 'sterically_blocked' | 'reversible_lewis_adduct';
  title: string;
  summary: string;
  deltaGKjMol?: number;
  deltaGDaggerKjMol?: number;
  halfLifeLabel?: string;
}

export interface ReactionContextInput {
  equiv?: number;
  pressureBar?: number;
  lightMode?: 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc' | 'uv';
  wavelengthNm?: number | null;
}

export interface MixtureReactivityLocalReport {
  confidenceTier: 'high' | 'competing' | 'out_of_domain';
  profiles: SpeciesReactivityProfileLocal[];
  pathways: PropertyPathwayLocal[];
  curvedArrowSuggestions: CurvedArrowSuggestionLocal[];
  warnings: string[];
  recommendedSolvent: SolventRecommendation;
  stage1Verdict?: Stage1GateVerdict;
}

export interface SmallByproductSpec {
  formula: string;
  smiles: string;
  atoms: Record<number, number>;
  bondSumKj: number;
  isGas: boolean;
}

/** 常见无机小分子、盐类与经典有机离去基团副产物基库（用于 ReactionT5 合法主产物的自动配平补全） */
const SMALL_BYPRODUCT_BASIS: SmallByproductSpec[] = [
  // 无机小分子与常见气体
  { formula: 'H2O', smiles: 'O', atoms: { 1: 2, 8: 1 }, bondSumKj: 926, isGas: false },
  { formula: 'HCl', smiles: 'Cl', atoms: { 1: 1, 17: 1 }, bondSumKj: 431, isGas: true },
  { formula: 'HBr', smiles: 'Br', atoms: { 1: 1, 35: 1 }, bondSumKj: 366, isGas: true },
  { formula: 'HI', smiles: 'I', atoms: { 1: 1, 53: 1 }, bondSumKj: 299, isGas: true },
  { formula: 'HF', smiles: 'F', atoms: { 1: 1, 9: 1 }, bondSumKj: 567, isGas: true },
  { formula: 'NH3', smiles: 'N', atoms: { 1: 3, 7: 1 }, bondSumKj: 1173, isGas: true },
  { formula: 'CO2', smiles: 'O=C=O', atoms: { 6: 1, 8: 2 }, bondSumKj: 1598, isGas: true },
  { formula: 'H2', smiles: '[H][H]', atoms: { 1: 2 }, bondSumKj: 436, isGas: true },
  { formula: 'N2', smiles: 'N#N', atoms: { 7: 2 }, bondSumKj: 945, isGas: true },
  { formula: 'H2S', smiles: 'S', atoms: { 1: 2, 16: 1 }, bondSumKj: 694, isGas: true },
  { formula: 'NO2', smiles: '[O-][N+]=O', atoms: { 7: 1, 8: 2 }, bondSumKj: 937, isGas: true },
  { formula: 'SO2', smiles: 'O=S=O', atoms: { 16: 1, 8: 2 }, bondSumKj: 1046, isGas: true },
  // 常见无机盐与氢氧化物副产物
  { formula: 'LiCl', smiles: '[Li+].[Cl-]', atoms: { 3: 1, 17: 1 }, bondSumKj: 469, isGas: false },
  { formula: 'LiBr', smiles: '[Li+].[Br-]', atoms: { 3: 1, 35: 1 }, bondSumKj: 423, isGas: false },
  { formula: 'LiI', smiles: '[Li+].[I-]', atoms: { 3: 1, 53: 1 }, bondSumKj: 352, isGas: false },
  { formula: 'NaCl', smiles: '[Na+].[Cl-]', atoms: { 11: 1, 17: 1 }, bondSumKj: 411, isGas: false },
  { formula: 'NaBr', smiles: '[Na+].[Br-]', atoms: { 11: 1, 35: 1 }, bondSumKj: 367, isGas: false },
  { formula: 'NaI', smiles: '[Na+].[I-]', atoms: { 11: 1, 53: 1 }, bondSumKj: 304, isGas: false },
  { formula: 'KCl', smiles: '[K+].[Cl-]', atoms: { 19: 1, 17: 1 }, bondSumKj: 427, isGas: false },
  { formula: 'KBr', smiles: '[K+].[Br-]', atoms: { 19: 1, 35: 1 }, bondSumKj: 380, isGas: false },
  { formula: 'KI', smiles: '[K+].[I-]', atoms: { 19: 1, 53: 1 }, bondSumKj: 325, isGas: false },
  { formula: 'NaOH', smiles: '[Na+].[OH-]', atoms: { 11: 1, 8: 1, 1: 1 }, bondSumKj: 760, isGas: false },
  { formula: 'KOH', smiles: '[K+].[OH-]', atoms: { 19: 1, 8: 1, 1: 1 }, bondSumKj: 760, isGas: false },
  { formula: 'LiOH', smiles: '[Li+].[OH-]', atoms: { 3: 1, 8: 1, 1: 1 }, bondSumKj: 780, isGas: false },
  { formula: 'AgCl', smiles: '[Ag+].[Cl-]', atoms: { 47: 1, 17: 1 }, bondSumKj: 314, isGas: false },
  { formula: 'AgBr', smiles: '[Ag+].[Br-]', atoms: { 47: 1, 35: 1 }, bondSumKj: 293, isGas: false },
  { formula: 'AgI', smiles: '[Ag+].[I-]', atoms: { 47: 1, 53: 1 }, bondSumKj: 255, isGas: false },
  // 常见有机离去基团与经典合成副产物（酯/酸酐/Wittig/Mitsunobu/磺酸酯）
  { formula: 'CH3OH', smiles: 'CO', atoms: { 6: 1, 1: 4, 8: 1 }, bondSumKj: 2039, isGas: false },
  { formula: 'C2H5OH', smiles: 'CCO', atoms: { 6: 2, 1: 6, 8: 1 }, bondSumKj: 3224, isGas: false },
  { formula: 'iPrOH', smiles: 'CC(C)O', atoms: { 6: 3, 1: 8, 8: 1 }, bondSumKj: 4409, isGas: false },
  { formula: 'tBuOH', smiles: 'CC(C)(C)O', atoms: { 6: 4, 1: 10, 8: 1 }, bondSumKj: 5594, isGas: false },
  { formula: 'PhOH', smiles: 'Oc1ccccc1', atoms: { 6: 6, 1: 6, 8: 1 }, bondSumKj: 5970, isGas: false },
  { formula: 'HCOOH', smiles: 'O=CO', atoms: { 6: 1, 1: 2, 8: 2 }, bondSumKj: 2018, isGas: false },
  { formula: 'AcOH', smiles: 'CC(=O)O', atoms: { 6: 2, 1: 4, 8: 2 }, bondSumKj: 3203, isGas: false },
  { formula: 'EtCO2H', smiles: 'CCC(=O)O', atoms: { 6: 3, 1: 6, 8: 2 }, bondSumKj: 4388, isGas: false },
  { formula: 'BzOH', smiles: 'O=C(O)c1ccccc1', atoms: { 6: 7, 1: 6, 8: 2 }, bondSumKj: 7130, isGas: false },
  { formula: 'MsOH', smiles: 'CS(=O)(=O)O', atoms: { 6: 1, 1: 4, 16: 1, 8: 3 }, bondSumKj: 3150, isGas: false },
  { formula: 'TsOH', smiles: 'Cc1ccc(S(=O)(=O)O)cc1', atoms: { 6: 7, 1: 8, 16: 1, 8: 3 }, bondSumKj: 8420, isGas: false },
  { formula: 'NaOTs', smiles: '[Na+].Cc1ccc(S(=O)(=O)[O-])cc1', atoms: { 11: 1, 6: 7, 1: 7, 16: 1, 8: 3 }, bondSumKj: 8380, isGas: false },
  { formula: 'Ph3PO', smiles: 'O=P(c1ccccc1)(c1ccccc1)c1ccccc1', atoms: { 6: 18, 1: 15, 15: 1, 8: 1 }, bondSumKj: 17450, isGas: false },
  { formula: 'MeNH2', smiles: 'CN', atoms: { 6: 1, 1: 5, 7: 1 }, bondSumKj: 2305, isGas: false },
  { formula: 'EtNH2', smiles: 'CCN', atoms: { 6: 2, 1: 7, 7: 1 }, bondSumKj: 3490, isGas: false },
  { formula: 'Me2NH', smiles: 'CNC', atoms: { 6: 2, 1: 7, 7: 1 }, bondSumKj: 3480, isGas: false },
  { formula: 'Et3N', smiles: 'CCN(CC)CC', atoms: { 6: 6, 1: 15, 7: 1 }, bondSumKj: 8220, isGas: false },
  { formula: 'CO', smiles: '[C-]#[O+]', atoms: { 6: 1, 8: 1 }, bondSumKj: 1072, isGas: true },
  { formula: 'CH4', smiles: 'C', atoms: { 6: 1, 1: 4 }, bondSumKj: 1652, isGas: true },
  { formula: 'C2H4', smiles: 'C=C', atoms: { 6: 2, 1: 4 }, bondSumKj: 2266, isGas: true },
  { formula: 'SO3', smiles: 'O=S(=O)=O', atoms: { 16: 1, 8: 3 }, bondSumKj: 1422, isGas: true },
  { formula: 'POCl3', smiles: 'O=P(Cl)(Cl)Cl', atoms: { 15: 1, 8: 1, 17: 3 }, bondSumKj: 1522, isGas: false },
  { formula: 'NH4Cl', smiles: '[NH4+].[Cl-]', atoms: { 7: 1, 1: 4, 17: 1 }, bondSumKj: 1720, isGas: false },
  { formula: 'NaOAc', smiles: '[Na+].CC(=O)[O-]', atoms: { 11: 1, 6: 2, 1: 3, 8: 2 }, bondSumKj: 3180, isGas: false },
  { formula: 'KOAc', smiles: '[K+].CC(=O)[O-]', atoms: { 19: 1, 6: 2, 1: 3, 8: 2 }, bondSumKj: 3180, isGas: false },
  { formula: 'Me2S', smiles: 'CSC', atoms: { 6: 2, 1: 6, 16: 1 }, bondSumKj: 3020, isGas: false },
  { formula: 'DMSO', smiles: 'CS(=O)C', atoms: { 6: 2, 1: 6, 16: 1, 8: 1 }, bondSumKj: 3420, isGas: false },
  { formula: 'B(OH)3', smiles: 'OB(O)O', atoms: { 5: 1, 8: 3, 1: 3 }, bondSumKj: 2890, isGas: false },
  { formula: 'Al(OH)3', smiles: 'O[Al](O)O', atoms: { 13: 1, 8: 3, 1: 3 }, bondSumKj: 2940, isGas: false },
  { formula: 'O2', smiles: 'O=O', atoms: { 8: 2 }, bondSumKj: 498, isGas: true },
  // 常见无机氧化还原金属氧化物/盐类副产物（专利/ReactionT5v2 常省略的固态无机副产物）
  { formula: 'MnO', smiles: 'O=[Mn]', atoms: { 25: 1, 8: 1 }, bondSumKj: 402, isGas: false },
  { formula: 'Mn(OH)2', smiles: 'O[Mn]O', atoms: { 25: 1, 8: 2, 1: 2 }, bondSumKj: 1420, isGas: false },
  { formula: 'MnCl2', smiles: 'Cl[Mn]Cl', atoms: { 25: 1, 17: 2 }, bondSumKj: 690, isGas: false },
  { formula: 'Cr2O3', smiles: 'O=[Cr]O[Cr]=O', atoms: { 24: 2, 8: 3 }, bondSumKj: 1960, isGas: false },
  { formula: 'Cu2O', smiles: '[Cu]O[Cu]', atoms: { 29: 2, 8: 1 }, bondSumKj: 540, isGas: false },
  { formula: 'CuO', smiles: 'O=[Cu]', atoms: { 29: 1, 8: 1 }, bondSumKj: 343, isGas: false },
  { formula: 'ZnO', smiles: 'O=[Zn]', atoms: { 30: 1, 8: 1 }, bondSumKj: 284, isGas: false },
  { formula: 'ZnCl2', smiles: 'Cl[Zn]Cl', atoms: { 30: 1, 17: 2 }, bondSumKj: 640, isGas: false },
  { formula: 'ZnBr2', smiles: 'Br[Zn]Br', atoms: { 30: 1, 35: 2 }, bondSumKj: 550, isGas: false },
  { formula: 'MgO', smiles: 'O=[Mg]', atoms: { 12: 1, 8: 1 }, bondSumKj: 363, isGas: false },
  { formula: 'MgCl2', smiles: 'Cl[Mg]Cl', atoms: { 12: 1, 17: 2 }, bondSumKj: 760, isGas: false },
  { formula: 'MgBr2', smiles: 'Br[Mg]Br', atoms: { 12: 1, 35: 2 }, bondSumKj: 650, isGas: false },
  { formula: 'Na2SO4', smiles: '[Na+].[Na+].[O-]S(=O)(=O)[O-]', atoms: { 11: 2, 16: 1, 8: 4 }, bondSumKj: 2450, isGas: false },
  { formula: 'NaHSO4', smiles: '[Na+].OS(=O)(=O)[O-]', atoms: { 11: 1, 1: 1, 16: 1, 8: 4 }, bondSumKj: 2480, isGas: false },
  { formula: 'Na2CO3', smiles: '[Na+].[Na+].[O-]C(=O)[O-]', atoms: { 11: 2, 6: 1, 8: 3 }, bondSumKj: 2080, isGas: false },
  { formula: 'NaHCO3', smiles: '[Na+].OC(=O)[O-]', atoms: { 11: 1, 1: 1, 6: 1, 8: 3 }, bondSumKj: 2100, isGas: false },
  { formula: 'K2CO3', smiles: '[K+].[K+].[O-]C(=O)[O-]', atoms: { 19: 2, 6: 1, 8: 3 }, bondSumKj: 2080, isGas: false },
  { formula: 'NaNO2', smiles: '[Na+].[O-]N=O', atoms: { 11: 1, 7: 1, 8: 2 }, bondSumKj: 1050, isGas: false },
  { formula: 'I2', smiles: 'II', atoms: { 53: 2 }, bondSumKj: 151, isGas: false },
  { formula: 'Br2', smiles: 'BrBr', atoms: { 35: 2 }, bondSumKj: 193, isGas: false },
];

/* 常见水相难溶盐沉淀规则已抽取至 ./ionicSolubilityRules（供产物图重写器共用，含 Al(OH)3） */
function paulingEn(z: number): number {
  const map: Record<number, number> = {
    1: 2.2, 3: 0.98, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98,
    11: 0.93, 14: 1.9, 15: 2.19, 16: 2.58, 17: 3.16, 19: 0.82, 35: 2.96, 53: 2.66,
  };
  return map[z] ?? 2.0;
}

/** Layer 2: Bell–Evans–Polanyi (BEP) + Eyring 动力学能垒估算器 */
export function estimateKineticBarrierBep(
  reactionClass: string,
  deltaGKjMol: number,
  tempK = 298.15
): KineticAssessmentLocal {
  const t = Math.max(0, Math.min(9999, tempK));
  const params: Record<string, [number, number, number]> = {
    acid_base: [6.0, 0.15, 2.0],
    ionic_precipitation: [10.0, 0.10, 4.0],
    hydrolysis_halide: [22.0, 0.20, 12.0],
    hydride_quench: [18.0, 0.15, 10.0],
    inorganic_redox_fast: [32.0, 0.25, 18.0],
    acyl_substitution: [48.0, 0.30, 22.0],
    alkene_electrophilic_addition: [56.0, 0.30, 28.0],
    carbonyl_reduction: [54.0, 0.30, 26.0],
    carbonyl_addition: [62.0, 0.35, 30.0],
    michael_conjugate_addition: [58.0, 0.30, 28.0],
    isocyanate_addition: [46.0, 0.25, 22.0],
    diels_alder_cycloaddition: [78.0, 0.25, 42.0],
    antiaromatic_instability: [20.0, 0.15, 10.0],
    sn2_nucleophilic: [96.0, 0.25, 45.0],
    eas_aromatic: [95.0, 0.50, 35.0],
    aromatic_halogenation: [106.0, 0.35, 76.0],
    aromatic_sulfonation: [96.0, 0.40, 72.0],
    aromatic_nitration: [88.0, 0.35, 62.0],
    friedel_crafts: [95.0, 0.35, 70.0],
    combustion_alkane: [195.0, 0.10, 165.0],
    kinetically_blocked_gas: [185.0, 0.10, 155.0],
    radical_abstraction: [55.0, 0.35, 20.0],
    halogen_pseudohalide_substitution: [58.0, 0.17, 36.0],
  };
  const [e0, alpha, floor] = params[reactionClass] ?? [85.0, 0.40, 20.0];
  // 过渡态理论物理下界：任意基元反应必满足 ΔG‡_fwd ≥ max(0, Δ_rG)，吸能反应额外保留合理逆向能垒，杜绝 TS‡ 低于产物 P
  const physFloor = deltaGKjMol > 0 ? deltaGKjMol + Math.max(2.0, floor * 0.5) : floor;
  const deltaGDagger = Math.max(physFloor, e0 + alpha * deltaGKjMol);
  return buildKineticFromBarrier(reactionClass, deltaGKjMol, deltaGDagger, t);
}

/** 由给定活化能垒 ΔG‡ 直接按 Eyring 方程计算速率常数与半衰期 */
export function buildKineticFromBarrier(
  reactionClass: string,
  deltaGKjMol: number,
  deltaGDagger: number,
  tempK = 298.15
): KineticAssessmentLocal {
  const t = Math.max(0, Math.min(9999, tempK));
  const safeBarrier =
    deltaGKjMol > 0 ? Math.max(deltaGDagger, deltaGKjMol + 1.0) : Math.max(0, deltaGDagger);
  const tSafe = Math.max(1e-3, t);
  const kbTOverH = 2.0836619e10 * tSafe;
  const exponent = t <= 1e-3 ? -1e9 : -(safeBarrier * 1000) / (8.3144626 * tSafe);
  const k = exponent < -700 ? 0 : kbTOverH * Math.exp(exponent);
  const halfLifeS = k > 1e-30 ? 0.693147 / k : Infinity;

  let halfLifeLabel = '> 1 年 · 动力学阻滞';
  if (halfLifeS < 1e-3) halfLifeLabel = '< 1 ms · 瞬时';
  else if (halfLifeS < 1.0) halfLifeLabel = `${Math.round(halfLifeS * 1000)} ms · 极快`;
  else if (halfLifeS < 60.0) halfLifeLabel = `${halfLifeS.toFixed(1)} s · 秒级`;
  else if (halfLifeS < 3600.0) halfLifeLabel = `${(halfLifeS / 60).toFixed(1)} min · 分钟级`;
  else if (halfLifeS < 86400.0 * 30) halfLifeLabel = `${(halfLifeS / 3600).toFixed(1)} h · 小时/天级`;

  // 动力学判定必须考虑实际温度（Eyring 半衰期），不能只看 298 K 式能垒阈值：
  // 同一 195 kJ/mol 的燃烧引发能垒在 800 K 下半衰期可以到秒级，而在 298 K 下接近永不反应。
  const kineticVerdict: KineticAssessmentLocal['kineticVerdict'] =
    !Number.isFinite(halfLifeS) || halfLifeS > 86400 * 30
      ? 'kinetically_blocked'
      : halfLifeS > 3600
        ? 'needs_heating_or_catalyst'
        : halfLifeS > 1.0
          ? 'room_temp_feasible'
          : 'instantaneous';

  return {
    reactionClass,
    deltaGKjMol: Math.round(deltaGKjMol * 10) / 10,
    deltaGDaggerKjMol: Math.round(safeBarrier * 10) / 10,
    // 禁止把 <5 ms 的半衰期四舍五入成 0：0 会在观察窗策略里被误判为“未计算”。
    halfLifeSeconds: Number.isFinite(halfLifeS) ? Number(halfLifeS.toPrecision(6)) : null,
    tempK: t,
    halfLifeLabel,
    kineticVerdict,
  };
}


/**
 * 休克尔（4n+2）与反休克尔（4n）规则芳香性判定引擎（O(V+E)，跨表示兼容 SMILES / Molfile order=4 / Kekulé）
 */
export function analyzeHuckelRings(
  g: ChemGraph,
  amap: Map<number, ChemGraph['atoms'][number]>,
  adj: Map<number, Array<{ to: number; order: number }>>
): { rings: HuckelRingReport[]; aromaticAtomIds: Set<number>; antiaromaticAtomIds: Set<number> } {
  const rings: HuckelRingReport[] = [];
  const aromaticAtomIds = new Set<number>();
  const antiaromaticAtomIds = new Set<number>();
  const seenKeys = new Set<string>();

  // 辅助：判断原子是否可能参与共轭平面环（排除 4 单键 sp3 碳；记录环外双键以过滤醌式/内酯交叉共轭）
  const isRingAtomConjugable = (
    a: ChemGraph['atoms'][number],
    ringSet: Set<number>
  ): { ok: boolean; piE: number; hasExoDouble: boolean } => {
    const nbs = adj.get(a.id) ?? [];
    const ringEdges = nbs.filter((e) => ringSet.has(e.to));
    const hasRingUnsat = ringEdges.some((e) => e.order >= 1.5);
    const hasExoDouble = nbs.some((e) => !ringSet.has(e.to) && e.order >= 2);
    const heavyDeg = nbs.filter((e) => amap.get(e.to)?.atomic_num !== 1).length;

    if (a.atomic_num === 6) {
      if (a.is_aromatic || hasRingUnsat) return { ok: true, piE: 1, hasExoDouble };
      if (a.formal_charge < 0) return { ok: true, piE: 2, hasExoDouble }; // 环戊二烯负离子 C- 献 2π
      if (a.formal_charge > 0) return { ok: true, piE: 0, hasExoDouble }; // 环庚三烯/环丙烯/环戊二烯正离子 C+ 献 0π
      if (hasExoDouble) return { ok: true, piE: 0, hasExoDouble: true }; // 环外羰基 C=O（如醌/环丙烯酮/内酯）
      return { ok: false, piE: 0, hasExoDouble: false }; // sp3 CH2 阻断共轭
    }
    if (a.atomic_num === 5) {
      return { ok: true, piE: 0, hasExoDouble }; // 硼空 p 轨道献 0π
    }
    if (a.atomic_num === 7) {
      if (hasRingUnsat) return { ok: true, piE: 1, hasExoDouble }; // 吡啶型 =N- 献 1π
      // 吡咯/咪唑型 -NH- / -NR-（环内全单键，孤对进环献 2π）
      if (a.formal_charge === 0 && heavyDeg <= 3) return { ok: true, piE: 2, hasExoDouble };
      return { ok: false, piE: 0, hasExoDouble };
    }
    if (a.atomic_num === 8 || a.atomic_num === 16) {
      if (hasRingUnsat && a.formal_charge > 0) return { ok: true, piE: 1, hasExoDouble }; // 吡喃鎓 O+
      if (a.formal_charge === 0 && ringEdges.length === 2 && !hasExoDouble) {
        return { ok: true, piE: 2, hasExoDouble: false }; // 呋喃/噻吩献 2π
      }
      return { ok: false, piE: 0, hasExoDouble };
    }
    return { ok: false, piE: 0, hasExoDouble: false };
  };

  // 查找所有 3..7 元最小无弦简单环
  const atomIds = g.atoms.filter((a) => a.atomic_num !== 1 && (adj.get(a.id)?.length ?? 0) >= 2).map((a) => a.id);
  for (const startId of atomIds) {
    const path: number[] = [startId];
    const dfs = (cur: number, depth: number) => {
      for (const e of adj.get(cur) ?? []) {
        const next = e.to;
        if (next === startId && depth >= 3) {
          const sortedKey = [...path].sort((a, b) => a - b).join(',');
          if (seenKeys.has(sortedKey)) continue;
          // 排除带内部弦的大环（保证是基本单环）
          let hasChord = false;
          for (let i = 0; i < path.length && !hasChord; i++) {
            for (let j = i + 2; j < path.length; j++) {
              if (i === 0 && j === path.length - 1) continue;
              if ((adj.get(path[i]) ?? []).some((x) => x.to === path[j])) {
                hasChord = true;
                break;
              }
            }
          }
          if (hasChord) continue;
          seenKeys.add(sortedKey);

          const ringSet = new Set(path);
          let allConj = true;
          let piSum = 0;
          let exoDoubleCount = 0;
          for (const id of path) {
            const atom = amap.get(id)!;
            const res = isRingAtomConjugable(atom, ringSet);
            if (!res.ok) {
              allConj = false;
              break;
            }
            piSum += res.piE;
            if (res.hasExoDouble) exoDoubleCount += 1;
          }
          if (!allConj) continue;

          // 休克尔 4n+2 vs 反休克尔 4n 判定：
          // 含环外双键（如苯醌 C=O、内酯、环酸酐）属于交叉共轭非芳香环，绝不因 0π 计数误触发 4n 反芳香性。
          let classification: HuckelRingReport['classification'] = 'nonaromatic';
          let ruleLabel = exoDoubleCount > 0 ? `${piSum}π 交叉共轭非芳香环` : `${piSum}π 非芳香环`;
          if (piSum >= 2 && (piSum - 2) % 4 === 0 && exoDoubleCount <= 1) {
            classification = 'aromatic';
            ruleLabel = `Hückel 4n+2 芳香环 (${piSum}π, n=${(piSum - 2) / 4})`;
            for (const id of path) aromaticAtomIds.add(id);
          } else if (piSum >= 4 && piSum % 4 === 0 && exoDoubleCount === 0) {
            classification = 'antiaromatic';
            ruleLabel = `反休克尔 4n 反芳香环 (${piSum}π, n=${piSum / 4})`;
            for (const id of path) antiaromaticAtomIds.add(id);
          }
          rings.push({ atomIds: [...path], ringSize: path.length, piElectrons: piSum, classification, ruleLabel });
          continue;
        }
        if (depth < 7 && next > startId && !path.includes(next)) {
          path.push(next);
          dfs(next, depth + 1);
          path.pop();
        }
      }
    };
    dfs(startId, 1);
  }

  // 兜底保留显式 Molfile order=4 / 1.5 或 is_aromatic 标记（兼容 10π 萘等稠环无单环路径情况）
  for (const b of g.bonds) {
    if (b.order === 4 || b.order === 1.5) {
      aromaticAtomIds.add(b.from);
      aromaticAtomIds.add(b.to);
    }
  }
  for (const a of g.atoms) {
    if (a.is_aromatic) aromaticAtomIds.add(a.id);
  }

  return { rings, aromaticAtomIds, antiaromaticAtomIds };
}

/** 轻量 Jacobi 实对称矩阵特征值求解器（N <= 24 耗时 < 0.2 ms，零外部依赖） */
function jacobiSymmetricEigen(mat: number[][]): { values: number[]; vectors: number[][] } {
  const n = mat.length;
  const a = mat.map((row) => [...row]);
  const v: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
  );
  const maxIter = Math.min(200, n * n * 6);
  for (let iter = 0; iter < maxIter; iter++) {
    let p = 0;
    let q = 1;
    let maxOff = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const val = Math.abs(a[i][j]);
        if (val > maxOff) {
          maxOff = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-8) break;
    const diff = a[q][q] - a[p][p];
    const t = Math.abs(diff) < 1e-12
      ? 1.0
      : (() => {
          const tau = diff / (2 * a[p][q]);
          return (tau >= 0 ? 1 : -1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
        })();
    const c = 1 / Math.sqrt(1 + t * t);
    const sn = t * c;
    const app = a[p][p];
    const aqq = a[q][q];
    const apq = a[p][q];
    a[p][p] = app - t * apq;
    a[q][q] = aqq + t * apq;
    a[p][q] = 0;
    a[q][p] = 0;
    for (let k = 0; k < n; k++) {
      if (k === p || k === q) continue;
      const akp = a[k][p];
      const akq = a[k][q];
      a[k][p] = a[p][k] = c * akp - sn * akq;
      a[k][q] = a[q][k] = sn * akp + c * akq;
    }
    for (let k = 0; k < n; k++) {
      const vkp = v[k][p];
      const vkq = v[k][q];
      v[k][p] = c * vkp - sn * vkq;
      v[k][q] = sn * vkp + c * vkq;
    }
  }
  const values = Array.from({ length: n }, (_, i) => a[i][i]);
  return { values, vectors: v };
}

/**
 * 杂原子休克尔分子轨道（Heteroatom-HMO）+ 前线分子轨道（FMO: HOMO / LUMO）求解器
 * 使用 Streitwieser 库仑积分 h_X 与共振积分 k_XY（单位 |β|，β < 0，故 x 值越大能量越低）
 */
export function computeHeteroatomHmoFmo(
  g: ChemGraph,
  amap: Map<number, ChemGraph['atoms'][number]>,
  adj: Map<number, Array<{ to: number; order: number }>>,
  aromaticAtomIds: Set<number>
): HmoFmoReport | null {
  // 1. 收集所有参与 π 共轭的原子（双键/三键/芳香原子 + 与 π 体系直接相连的孤对杂原子 N/O/S）
  const unsatSet = new Set<number>();
  for (const b of g.bonds) {
    if (b.order >= 1.5) {
      const a1 = amap.get(b.from);
      const a2 = amap.get(b.to);
      if (a1 && [5, 6, 7, 8, 16].includes(a1.atomic_num)) unsatSet.add(a1.id);
      if (a2 && [5, 6, 7, 8, 16].includes(a2.atomic_num)) unsatSet.add(a2.id);
    }
  }
  for (const id of aromaticAtomIds) unsatSet.add(id);
  if (unsatSet.size < 2) return null;

  const piSet = new Set<number>(unsatSet);
  for (const id of unsatSet) {
    for (const e of adj.get(id) ?? []) {
      const nb = amap.get(e.to);
      if (!nb || piSet.has(nb.id)) continue;
      if ([7, 8, 16].includes(nb.atomic_num) && nb.formal_charge <= 0) {
        piSet.add(nb.id);
      }
    }
  }

  // 2. 选取最大的连通 π 共轭子图（上限 24 原子以保证 < 0.2 ms 实时响应）
  const visited = new Set<number>();
  let bestComp: number[] = [];
  for (const id of piSet) {
    if (visited.has(id)) continue;
    const comp: number[] = [];
    const q = [id];
    visited.add(id);
    while (q.length > 0) {
      const cur = q.shift()!;
      comp.push(cur);
      for (const e of adj.get(cur) ?? []) {
        if (piSet.has(e.to) && !visited.has(e.to)) {
          visited.add(e.to);
          q.push(e.to);
        }
      }
    }
    if (comp.length > bestComp.length) bestComp = comp;
  }
  if (bestComp.length < 2 || bestComp.length > 24) return null;

  const n = bestComp.length;
  const idxMap = new Map<number, number>(bestComp.map((id, i) => [id, i]));
  const hMat: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  let totalPiE = 0;

  // Streitwieser 杂原子参数
  for (let i = 0; i < n; i++) {
    const a = amap.get(bestComp[i])!;
    const inUnsat = unsatSet.has(a.id);
    let hX = 0.0;
    let piE = 1;
    if (a.atomic_num === 6) {
      hX = a.formal_charge < 0 ? -0.5 : a.formal_charge > 0 ? 0.5 : 0.0;
      piE = a.formal_charge < 0 ? 2 : a.formal_charge > 0 ? 0 : 1;
    } else if (a.atomic_num === 7) {
      if (inUnsat && (adj.get(a.id) ?? []).some((e) => e.order >= 1.5 && idxMap.has(e.to))) {
        hX = 0.5; // 吡啶/亚胺型 =N-
        piE = 1;
      } else {
        hX = 1.5; // 吡咯/胺孤对 -NH-
        piE = 2;
      }
    } else if (a.atomic_num === 8) {
      if (inUnsat && (adj.get(a.id) ?? []).some((e) => e.order >= 2 && idxMap.has(e.to))) {
        hX = 1.0; // 羰基 =O
        piE = 1;
      } else {
        hX = 2.0; // 呋喃/羟基/醚孤对 -O-
        piE = 2;
      }
    } else if (a.atomic_num === 16) {
      hX = inUnsat ? 0.5 : 1.0;
      piE = inUnsat ? 1 : 2;
    } else if (a.atomic_num === 5) {
      hX = -1.0;
      piE = 0;
    }
    hMat[i][i] = hX;
    totalPiE += piE;
  }

  for (const b of g.bonds) {
    const i = idxMap.get(b.from);
    const j = idxMap.get(b.to);
    if (i === undefined || j === undefined) continue;
    const z1 = amap.get(b.from)!.atomic_num;
    const z2 = amap.get(b.to)!.atomic_num;
    let kXY = 1.0;
    if (z1 === 6 && z2 === 6) kXY = 1.0;
    else if ((z1 === 6 && z2 === 8) || (z1 === 8 && z2 === 6)) kXY = b.order >= 2 ? 1.0 : 0.8;
    else if ((z1 === 6 && z2 === 7) || (z1 === 7 && z2 === 6)) kXY = b.order >= 2 ? 1.0 : 0.8;
    else if (z1 === 16 || z2 === 16) kXY = 0.7;
    hMat[i][j] = kXY;
    hMat[j][i] = kXY;
  }

  const { values, vectors } = jacobiSymmetricEigen(hMat);
  // 按能量从低到高排序（β < 0，所以 x 值从大到小排列！）
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => values[b] - values[a]);
  const occCount = Math.min(n, Math.max(1, Math.floor(totalPiE / 2)));
  const homoCol = order[occCount - 1];
  const lumoCol = occCount < n ? order[occCount] : order[n - 1];

  const homoEnergyBeta = Math.round(values[homoCol] * 1000) / 1000;
  const lumoEnergyBeta = Math.round(values[lumoCol] * 1000) / 1000;
  const homoLumoGapBeta = Math.round(Math.max(0, homoEnergyBeta - lumoEnergyBeta) * 1000) / 1000;

  const homoCoeffsSq: Record<number, number> = {};
  const lumoCoeffsSq: Record<number, number> = {};
  let topHomoAtomId: number | null = null;
  let topHomoVal = -1;
  let topLumoAtomId: number | null = null;
  let topLumoVal = -1;

  for (let i = 0; i < n; i++) {
    const atomId = bestComp[i];
    const hc = Math.round(vectors[i][homoCol] * vectors[i][homoCol] * 1000) / 1000;
    const lc = Math.round(vectors[i][lumoCol] * vectors[i][lumoCol] * 1000) / 1000;
    homoCoeffsSq[atomId] = hc;
    lumoCoeffsSq[atomId] = lc;
    if (hc > topHomoVal) {
      topHomoVal = hc;
      topHomoAtomId = atomId;
    }
    if (lc > topLumoVal) {
      topLumoVal = lc;
      topLumoAtomId = atomId;
    }
  }

  return {
    piAtomIds: bestComp,
    piElectrons: totalPiE,
    homoEnergyBeta,
    lumoEnergyBeta,
    homoLumoGapBeta,
    homoCoeffsSq,
    lumoCoeffsSq,
    topHomoAtomId,
    topLumoAtomId,
  };
}

/** Layer 0: O(N) 单分子物性提取（纯图结构与通用物化规律，零反应对硬编码） */
export function profileSpeciesLocal(node: CanvasNode): SpeciesReactivityProfileLocal {
  const g = node.graph;
  const summary = computeSummary(g);
  const formula = summary.formula;
  const heavyAtoms = g.atoms.filter((a) => a.atomic_num !== 1).length;
  const carbonCount = g.atoms.filter((a) => a.atomic_num === 6).length;
  const amap = new Map(g.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order });
    adj.get(b.to)?.push({ to: b.from, order: b.order });
  }

  let oxidantE0V: number | null = null;
  let reductantE0V: number | null = null;
  let pkaAcid: number | null = null;
  let pkaConjAcid: number | null = null;
  let waterSensitiveHalide = false;
  let containsProticOrWater = false;
  let isWater = false;
  let isStrongHydride = false;
  let isHydrideDonor = false;
  // 第一性原理开壳层奇电子自由基判定：显式未成对电子或主族总价电子数为奇数（如 NO2、NO、ClO2、CH3•）
  const MAIN_GROUP_VE: Record<number, number> = {
    1: 1, 2: 2, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 10: 8,
    11: 1, 12: 2, 13: 3, 14: 4, 15: 5, 16: 6, 17: 7, 18: 8,
    19: 1, 20: 2, 31: 3, 32: 4, 33: 5, 34: 6, 35: 7, 36: 8,
    37: 1, 38: 2, 49: 3, 50: 4, 51: 5, 52: 6, 53: 7, 54: 8,
  };
  let isRadical = g.atoms.some((a) => (a.radical_electrons ?? 0) > 0);
  if (!isRadical && g.atoms.length > 0 && g.atoms.every((a) => MAIN_GROUP_VE[a.atomic_num] !== undefined)) {
    let totalVe = 0;
    for (const a of g.atoms) {
      totalVe += (MAIN_GROUP_VE[a.atomic_num] ?? 0) + (a.implicit_h || 0) - (a.formal_charge || 0);
    }
    if ((totalVe & 1) !== 0) {
      isRadical = true;
    }
  }
  let isEtherSolvent = false;
  let isInertSolvent = false;
  let isStandardSolvent = false;
  let isStericallyHinderedBase = false;
  let isCarbodiimide = false;
  let isLewisAcid = false;
  let isLewisBase = false;
  let isStrongOxidant = false;
  let isStrainedAnhydride = false;
  let isFlammableHydrocarbon = false;
  let isDioxygen = false;
  let isDihydrogen = false;
  let isDinitrogen = false;
  let isIonicSalt = false;
  let isAzide = false;
  let isCyanideOrSulfide = false;
  let isPolarizableHalogenElectrophile = false;
  let isPseudohalideNucleophile = false;
  let isAcylHalide = false;
  let isAnhydride = false;
  let isAcylNucleophile = false;
  let acylNucleophileStrength: 'strong' | 'alcohol' | 'phenol_aniline' | null = null;
  let isAcylationCatalyst = false;
  const upgradeAcylNu = (lvl: 'strong' | 'alcohol' | 'phenol_aniline') => {
    const rank = { phenol_aniline: 1, alcohol: 2, strong: 3 };
    if (!acylNucleophileStrength || rank[lvl] > rank[acylNucleophileStrength]) {
      acylNucleophileStrength = lvl;
    }
  };
  let hasSn2AlkylHalide = false;
  let sn2LeavingHalogenZ: number | null = null;
  let isSn2Nucleophile = false;
  let sn2NuHalogenZ: number | null = null;
  let hasNonAromaticAlkene = false;
  let isAlkeneElectrophile = false;
  let isPeroxyacid = false;
  let hasAlcoholOh = false;
  let hasAldehydeOrKetone = false;
  let isCarbonylNucleophile = false;
  let isGrignardReagent = false;
  const cations: string[] = [];
  const anions: string[] = [];

  const hasHydrogenOn = (atomId: number): boolean => {
    const a = amap.get(atomId);
    if (!a) return false;
    if ((a.implicit_h || 0) > 0) return true;
    return (adj.get(atomId) ?? []).some((e) => amap.get(e.to)?.atomic_num === 1);
  };

  // 休克尔 (4n+2) / 反休克尔 (4n) 芳香环感知 + 杂原子 HMO/FMO 前线轨道求解
  const huckel = analyzeHuckelRings(g, amap, adj);
  const aromaticAtomIds = huckel.aromaticAtomIds;
  const isAtomAromatic = (atomId: number): boolean => aromaticAtomIds.has(atomId);
  const hasAromaticRing = huckel.rings.some((r) => r.classification === 'aromatic') || aromaticAtomIds.size >= 5;
  const hasAntiaromaticRing = huckel.rings.some((r) => r.classification === 'antiaromatic');
  const fmo = computeHeteroatomHmoFmo(g, amap, adj, aromaticAtomIds);
  let hasConjugatedDiene = false;
  let hasEnoneDienophile = false;
  let isSoftConjugateNucleophile = false;

  // --- 1. Small inorganic / diatomic / simple mineral species by exact formula ---
  if (formula === 'HNO3' || formula === 'NO3H') {
    oxidantE0V = 0.96;
    pkaAcid = -1.4;
    containsProticOrWater = true;
  } else if (formula === 'H2SO4' || formula === 'H2O4S') {
    oxidantE0V = 0.17;
    pkaAcid = -3.0;
    containsProticOrWater = true;
    anions.push('SO4^2-');
  } else if (formula === 'HClO4' || formula === 'ClHO4') {
    oxidantE0V = 1.19;
    pkaAcid = -10.0;
    containsProticOrWater = true;
  } else if (formula === 'H3PO4' || formula === 'H3O4P') {
    pkaAcid = 2.15;
    containsProticOrWater = true;
    anions.push('PO4^3-');
  } else if (formula === 'HF' || formula === 'FH') {
    const hfMs = resolveMediumState(node);
    if (isAnhydrousNeat(hfMs)) {
      // 无水液态 HF：强氢键自偶电离，Hammett 酸度 H₀ ≈ -11.0，可对烯烃发生氢氟化加成并与 SbF₅ 构成超强酸
      pkaAcid = hfMs.hammettH0 ?? -11.0;
      containsProticOrWater = false;
      isAlkeneElectrophile = true;
    } else {
      // 氢氟酸水溶液：受强 H-F 键与水合作用限制，表观为中弱酸 (pKa = 3.17)
      pkaAcid = 3.17;
      containsProticOrWater = true;
    }
  } else if (formula === 'HCl' || formula === 'ClH') {
    pkaAcid = -6.3;
    containsProticOrWater = true;
    isAlkeneElectrophile = true;
    anions.push('Cl-');
  } else if (formula === 'HBr' || formula === 'BrH') {
    pkaAcid = -9.0;
    reductantE0V = 1.07;
    containsProticOrWater = true;
    isAlkeneElectrophile = true;
    anions.push('Br-');
  } else if (formula === 'HI' || formula === 'IH') {
    pkaAcid = -10.0;
    reductantE0V = 0.54;
    containsProticOrWater = true;
    isAlkeneElectrophile = true;
    anions.push('I-');
  } else if (formula === 'H2O' || formula === 'OH2') {
    pkaAcid = 15.7;
    pkaConjAcid = -1.7;
    containsProticOrWater = true;
    isWater = true;
  } else if (formula === 'H2O2') {
    oxidantE0V = 1.78;
    reductantE0V = 0.68;
    containsProticOrWater = true;
  } else if (formula === 'Cl3P' || formula === 'PCl3') {
    reductantE0V = -0.28;
    waterSensitiveHalide = true;
  } else if (['Cl3OP', 'POCl3', 'Cl2OS', 'SOCl2', 'Cl5P', 'PCl5', 'Cl4Si', 'SiCl4'].includes(formula)) {
    waterSensitiveHalide = true;
  } else if (formula === 'O2') {
    oxidantE0V = 1.23;
    isDioxygen = true;
  } else if (formula === 'H2') {
    reductantE0V = 0.0;
    isDihydrogen = true;
  } else if (formula === 'N2') {
    isDinitrogen = true;
  } else if (formula === 'Br2') {
    oxidantE0V = 1.07;
    isAlkeneElectrophile = true;
    isPolarizableHalogenElectrophile = true;
  } else if (formula === 'Cl2') {
    oxidantE0V = 1.36;
    isAlkeneElectrophile = true;
    isPolarizableHalogenElectrophile = true;
  } else if (formula === 'I2') {
    oxidantE0V = 0.54;
    isPolarizableHalogenElectrophile = true;
  } else if (['ClI', 'ICl', 'BrI', 'IBr', 'BrCl', 'ClBr'].includes(formula)) {
    oxidantE0V = 1.1;
    isAlkeneElectrophile = true;
    isPolarizableHalogenElectrophile = true;
  } else if (formula === 'CHN' || formula === 'HCN') {
    pkaAcid = 9.2;
    isCarbonylNucleophile = true;
  } else if (formula === 'H3N' || formula === 'NH3') {
    pkaConjAcid = 9.25;
    isAcylNucleophile = true;
    upgradeAcylNu('strong');
    isSn2Nucleophile = true;
    isCarbonylNucleophile = true;
  }

  // --- 2. General hydrocarbon perception (alkanes, cycloalkanes, arenes) ---
  const onlyCH = g.atoms.length > 0 && g.atoms.every((a) => a.atomic_num === 6 || a.atomic_num === 1) && carbonCount > 0;
  const hasUnsat = g.bonds.some((b) => b.order >= 2);
  if (onlyCH) {
    isFlammableHydrocarbon = true;
    if (reductantE0V === null) reductantE0V = 0.17;
  }

  // --- 3. General bond-level perception (water-sensitive halides, alkenes, P(III)) ---
  for (const b of g.bonds) {
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    const minZ = Math.min(a1.atomic_num, a2.atomic_num);
    const maxZ = Math.max(a1.atomic_num, a2.atomic_num);
    if (
      (minZ === 15 && (maxZ === 17 || maxZ === 35)) ||
      (minZ === 16 && (maxZ === 17 || maxZ === 35)) ||
      (minZ === 14 && (maxZ === 17 || maxZ === 35))
    ) {
      waterSensitiveHalide = true;
    }
    if (a1.atomic_num === 6 && a2.atomic_num === 6 && b.order === 2 && !isAtomAromatic(a1.id) && !isAtomAromatic(a2.id)) {
      hasNonAromaticAlkene = true;
    }
    if (a1.atomic_num === 15 || a2.atomic_num === 15) {
      const pAtom = a1.atomic_num === 15 ? a1 : a2;
      const pNbs = adj.get(pAtom.id) ?? [];
      const hasPO = pNbs.some((e) => e.order >= 2 && amap.get(e.to)?.atomic_num === 8);
      if (!hasPO && pNbs.length <= 3 && reductantE0V === null) {
        reductantE0V = -0.20;
      }
    }
  }

  // --- 4. General atom/functional-group & ion perception ---
  for (const a of g.atoms) {
    const nbs = adj.get(a.id) ?? [];
    const heavyNbs = nbs.filter((e) => amap.get(e.to)?.atomic_num !== 1);
    const hasH = hasHydrogenOn(a.id);

    // 4a. Monatomic metal cations & zero-valent metals
    if (heavyNbs.length === 0) {
      if (a.formal_charge > 0) {
        isIonicSalt = true;
        if (a.atomic_num === 47 && a.formal_charge === 1) cations.push('Ag+');
        else if (a.atomic_num === 13 && a.formal_charge === 3) cations.push('Al3+');
        else if (a.atomic_num === 56 && a.formal_charge === 2) cations.push('Ba2+');
        else if (a.atomic_num === 82 && a.formal_charge === 2) cations.push('Pb2+');
        else if (a.atomic_num === 20 && a.formal_charge === 2) cations.push('Ca2+');
        else if (a.atomic_num === 29 && a.formal_charge === 2) cations.push('Cu2+');
        else if (a.atomic_num === 26 && a.formal_charge === 3) cations.push('Fe3+');
        else if (a.atomic_num === 26 && a.formal_charge === 2) {
          cations.push('Fe2+');
          reductantE0V = Math.min(reductantE0V ?? 99, 0.77);
        } else if (a.atomic_num === 12 && a.formal_charge === 2) cations.push('Mg2+');
        else if (a.atomic_num === 30 && a.formal_charge === 2) cations.push('Zn2+');
      } else if (a.formal_charge === 0 && g.atoms.length === 1) {
        // Elemental metals (Cu, Zn, Fe, Mg, Na, K, Al, Ag)
        const metalE0: Record<number, number> = {
          3: -3.04, 11: -2.71, 12: -2.37, 13: -1.66, 19: -2.93, 20: -2.87,
          26: -0.44, 29: 0.34, 30: -0.76, 47: 0.80,
        };
        if (metalE0[a.atomic_num] !== undefined) {
          reductantE0V = metalE0[a.atomic_num];
        }
      } else if (a.formal_charge < 0) {
        isIonicSalt = true;
        if (a.atomic_num === 1 && a.formal_charge === -1) {
          // Hydride ion [H-]
          isStrongHydride = true;
          isHydrideDonor = true;
          reductantE0V = Math.min(reductantE0V ?? 99, -2.25);
          pkaConjAcid = Math.max(pkaConjAcid ?? -99, 35.0);
        } else if (a.atomic_num === 9 && a.formal_charge === -1) {
          anions.push('F-');
          pkaConjAcid = Math.max(pkaConjAcid ?? -99, 3.17);
        } else if (a.atomic_num === 17 && a.formal_charge === -1) {
          anions.push('Cl-');
        } else if (a.atomic_num === 35 && a.formal_charge === -1) {
          anions.push('Br-');
          reductantE0V = Math.min(reductantE0V ?? 99, 1.07);
          isSn2Nucleophile = true;
          sn2NuHalogenZ = 35;
        } else if (a.atomic_num === 53 && a.formal_charge === -1) {
          anions.push('I-');
          reductantE0V = Math.min(reductantE0V ?? 99, 0.54);
          isSn2Nucleophile = true;
          sn2NuHalogenZ = 53;
        } else if (a.atomic_num === 8 && a.formal_charge === -1 && hasH) {
          // Hydroxide [OH-]
          anions.push('OH-');
          pkaConjAcid = Math.max(pkaConjAcid ?? -99, 15.7);
          containsProticOrWater = true;
          isSn2Nucleophile = true;
        } else if (a.atomic_num === 16 && a.formal_charge === -1 && hasH) {
          // Hydrosulfide [SH-]
          isSn2Nucleophile = true;
        } else if (a.atomic_num === 16 && a.formal_charge === -2) {
          anions.push('S^2-');
        }
      }
    }

    // 4b. Complex hydride ions ([AlH4-], [BH4-]) & neutral Al-H / B-H hydride donors (e.g. DIBAL-H, BH3)
    if (a.atomic_num === 13 && a.formal_charge === -1) {
      isStrongHydride = true;
      isHydrideDonor = true;
      isIonicSalt = true;
      reductantE0V = Math.min(reductantE0V ?? 99, -2.25);
      pkaConjAcid = Math.max(pkaConjAcid ?? -99, 35.0);
    } else if (a.atomic_num === 13 && a.formal_charge === 0 && hasHydrogenOn(a.id)) {
      isStrongHydride = true;
      isHydrideDonor = true;
      reductantE0V = Math.min(reductantE0V ?? 99, -1.85);
      pkaConjAcid = Math.max(pkaConjAcid ?? -99, 32.0);
    }
    if (a.atomic_num === 5 && a.formal_charge === -1) {
      isHydrideDonor = true;
      isIonicSalt = true;
      reductantE0V = Math.min(reductantE0V ?? 99, -1.24);
    } else if (a.atomic_num === 5 && a.formal_charge === 0 && hasHydrogenOn(a.id)) {
      isHydrideDonor = true;
      reductantE0V = Math.min(reductantE0V ?? 99, -1.2);
    }

    // 4b2. 弱酸共轭碱阴离子（氰根 [C-]#N、硫离子 S2-/HS-）：遇强酸瞬间质子化逸出挥发气体
    if (a.atomic_num === 6 && a.formal_charge < 0) {
      const tripleN = heavyNbs.some((e) => e.order >= 3 && amap.get(e.to)?.atomic_num === 7);
      if (tripleN) {
        anions.push('CN-');
        isIonicSalt = true;
        isCyanideOrSulfide = true;
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, 9.21); // HCN pKa ≈ 9.21
      }
    }
    if (a.atomic_num === 16 && a.formal_charge < 0 && heavyNbs.length === 0) {
      isIonicSalt = true;
      isCyanideOrSulfide = true;
      pkaConjAcid = Math.max(pkaConjAcid ?? -99, a.formal_charge <= -2 ? 12.9 : 7.0); // H2S/HS-
    }

    // 4b3. 格氏试剂 R-Mg-X 及二价碱土氢氧化物 M(OH)2（共价写法如 O[Ca]O / O[Ba]O）
    if (a.atomic_num === 12) {
      const cNb = heavyNbs.find((e) => amap.get(e.to)?.atomic_num === 6);
      const halNb = heavyNbs.find((e) => [17, 35, 53].includes(amap.get(e.to)?.atomic_num ?? 0));
      if (cNb && (halNb || heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 6).length >= 2)) {
        isGrignardReagent = true;
        isCarbonylNucleophile = true;
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, 40.0);
      }
    }
    if ([12, 20, 56].includes(a.atomic_num) && heavyNbs.length >= 2) {
      const ohNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 8 && hasHydrogenOn(e.to));
      if (ohNbs.length >= 2) {
        isIonicSalt = true;
        containsProticOrWater = true;
        anions.push('OH-');
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, 15.7);
      }
    }

    // 4c. Oxo-anions & high-valent transition metal oxidants
    if (a.atomic_num === 7) {
      const oNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 8);
      const negONbs = oNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) < 0);
      const ohONbs = oNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) === 0 && hasHydrogenOn(e.to));
      if (oNbs.length === 2 && negONbs.length >= 1) {
        // 亚硝酸根 NO2- (HNO2 pKa ≈ 3.35)
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, 3.35);
        isIonicSalt = true;
      } else if (oNbs.length === 3 && ohONbs.length >= 1) {
        pkaAcid = Math.min(pkaAcid ?? 99, -1.4);
        containsProticOrWater = true;
      }
    }
    if (a.atomic_num === 17) {
      const oNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 8);
      const ohONbs = oNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) === 0 && hasHydrogenOn(e.to));
      if (oNbs.length === 4 && ohONbs.length >= 1) {
        // 高氯酸 HClO4
        pkaAcid = Math.min(pkaAcid ?? 99, -10.0);
        containsProticOrWater = true;
      }
    }
    if (a.atomic_num === 15) {
      const oNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 8);
      const negONbs = oNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) < 0);
      const ohONbs = oNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) === 0 && hasHydrogenOn(e.to));
      if (oNbs.length === 4 && ohONbs.length >= 1 && negONbs.length === 0) {
        pkaAcid = Math.min(pkaAcid ?? 99, 2.15);
        containsProticOrWater = true;
        anions.push('PO4^3-');
      } else if (oNbs.length === 4 && negONbs.length >= 1) {
        isIonicSalt = true;
        if (negONbs.length >= 3) anions.push('PO4^3-');
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, negONbs.length >= 3 ? 12.3 : negONbs.length === 2 ? 7.2 : 2.15);
      }
    }
    if (a.atomic_num === 25) {
      const oNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 8);
      if (oNbs.length >= 4) {
        oxidantE0V = Math.max(oxidantE0V ?? -99, 1.51); // MnO4-
        isIonicSalt = true;
      } else if (oNbs.length === 2) {
        oxidantE0V = Math.max(oxidantE0V ?? -99, 1.23); // 活性 MnO2（苄位/烯丙位醇选择性氧化剂）
      }
    }
    if (a.atomic_num === 24) {
      const oNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 8);
      if (oNbs.length >= 3) {
        oxidantE0V = Math.max(oxidantE0V ?? -99, 1.33); // CrO4^2- / Cr2O7^2-
        isIonicSalt = true;
      }
    }
    if (a.atomic_num === 16) {
      const oNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 8);
      const sNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 16);
      const negONbs = oNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) < 0);
      const ohONbs = oNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) === 0 && hasHydrogenOn(e.to));
      const cNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 6);
      if (oNbs.length === 4 && ohONbs.length >= 1) {
        // 硫酸 H2SO4 / 硫酸氢根 HSO4-
        pkaAcid = Math.min(pkaAcid ?? 99, ohONbs.length >= 2 ? -3.0 : 1.99);
        containsProticOrWater = true;
      } else if (oNbs.length === 3 && cNbs.length === 1 && ohONbs.length >= 1) {
        // 磺酸 R-SO3H (如 TsOH/MsOH)
        pkaAcid = Math.min(pkaAcid ?? 99, -2.8);
        containsProticOrWater = true;
      } else if (oNbs.length === 1 && cNbs.length === 2) {
        // 亚砜 R2S=O / R2[S+]-[O-] (如 DMSO，氧中心强路易斯/布朗斯特碱，共轭酸 pKaH ≈ -1.5)
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, -1.5);
      }
      if (oNbs.length === 4 && negONbs.length >= 2) {
        anions.push('SO4^2-');
        isIonicSalt = true;
      } else if (oNbs.length === 3 && sNbs.length === 1 && negONbs.length >= 1) {
        // Thiosulfate S2O3^2-
        reductantE0V = Math.min(reductantE0V ?? 99, 0.08);
        isIonicSalt = true;
      } else if (oNbs.length === 3 && sNbs.length === 0 && negONbs.length >= 1) {
        // Sulfite SO3^2- / HSO3- (pKa1 H2SO3 ≈ 1.85, pKa2 ≈ 7.2)
        reductantE0V = Math.min(reductantE0V ?? 99, -0.09);
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, negONbs.length >= 2 ? 7.2 : 1.85);
        isIonicSalt = true;
      }
    }

    // 4d. Anionic organic nucleophiles (CN-, RO-, RS-, N3-)
    if (a.atomic_num === 6 && a.formal_charge === -1 && nbs.some((e) => e.order === 3 && amap.get(e.to)?.atomic_num === 7)) {
      isSn2Nucleophile = true;
      isCarbonylNucleophile = true;
      isIonicSalt = true;
    }
    if (a.atomic_num === 8 && a.formal_charge === -1 && heavyNbs.length === 1 && amap.get(heavyNbs[0].to)?.atomic_num === 6) {
      const cAtom = amap.get(heavyNbs[0].to)!;
      const cHasDoubleO = (adj.get(cAtom.id) ?? []).some((e) => e.order >= 2 && amap.get(e.to)?.atomic_num === 8);
      if (!cHasDoubleO) {
        // Alkoxide RO-
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, 16.0);
        isSn2Nucleophile = true;
        isIonicSalt = true;
      }
    }
    if (a.atomic_num === 16 && a.formal_charge === -1 && heavyNbs.length === 1 && amap.get(heavyNbs[0].to)?.atomic_num === 6) {
      const cId = heavyNbs[0].to;
      const cEdges = adj.get(cId) ?? [];
      const isThiocyanate = cEdges.some((ce) => ce.order === 3 && amap.get(ce.to)?.atomic_num === 7);
      if (isThiocyanate) {
        // 硫氰酸根 SCN- (HSCN pKa ≈ 0.9)
        anions.push('SCN-');
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, 0.9);
        isIonicSalt = true;
      } else {
        // Thiolate RS-
        isSn2Nucleophile = true;
        isIonicSalt = true;
      }
    }
    if (a.atomic_num === 7 && a.formal_charge === -1 && heavyNbs.length === 1 && amap.get(heavyNbs[0].to)?.atomic_num === 6) {
      const cId = heavyNbs[0].to;
      const cEdges = adj.get(cId) ?? [];
      if (cEdges.some((ce) => ce.order === 2 && amap.get(ce.to)?.atomic_num === 16)) {
        anions.push('SCN-');
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, 0.9);
        isIonicSalt = true;
      }
    }
    if (
      a.atomic_num === 7 &&
      ((a.formal_charge === -1 && nbs.some((e) => amap.get(e.to)?.atomic_num === 7)) ||
        nbs.filter((e) => amap.get(e.to)?.atomic_num === 7 && e.order >= 2).length === 2)
    ) {
      // 仅识别游离叠氮阴离子 N3- 或 HN3（连通分量严格仅含 3 个 N 及可选 H），排除共价有机叠氮 R–N=[N+]=[N-]
      const comp = new Set<number>([a.id]);
      const q = [a.id];
      let onlyNAndH = true;
      let nCount = 1;
      while (q.length > 0 && onlyNAndH) {
        const cur = q.shift()!;
        for (const e of adj.get(cur) ?? []) {
          if (comp.has(e.to)) continue;
          const nbZ = amap.get(e.to)?.atomic_num;
          if (nbZ === 7) {
            comp.add(e.to);
            nCount += 1;
            q.push(e.to);
          } else if (nbZ === 1) {
            comp.add(e.to);
          } else {
            onlyNAndH = false;
            break;
          }
        }
      }
      if (onlyNAndH && nCount === 3) {
        // Azide N3- (共轭酸 HN3 的 pKa ≈ 4.65，常压沸点 37 °C 极易挥发)
        isSn2Nucleophile = true;
        isIonicSalt = true;
        isAzide = true;
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, 4.65);
      }
    }

    // 4e. Carbonyl, acyl halide, anhydride, carbonate/bicarbonate, and SN2 alkyl halide perception
    if (a.atomic_num === 6) {
      const doubleO = nbs.find((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
      if (doubleO) {
        const otherHeavy = heavyNbs.filter((e) => e.to !== doubleO.to);
        const oSingleNbs = otherHeavy.filter((e) => e.order === 1 && amap.get(e.to)?.atomic_num === 8);
        const negO = oSingleNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) < 0);
        const ohNb = oSingleNbs.filter((e) => (amap.get(e.to)?.formal_charge ?? 0) === 0 && hasHydrogenOn(e.to));

        if (negO.length === 2 && otherHeavy.length === 2) {
          // Carbonate CO3^2-
          anions.push('CO3^2-');
          pkaConjAcid = Math.max(pkaConjAcid ?? -99, 10.3);
          isIonicSalt = true;
        } else if (negO.length === 1 && ohNb.length === 1 && otherHeavy.length === 2) {
          // Bicarbonate HCO3-
          pkaConjAcid = Math.max(pkaConjAcid ?? -99, 6.35);
          pkaAcid = Math.min(pkaAcid ?? 99, 10.3);
          isIonicSalt = true;
        } else if (negO.length === 1 && oSingleNbs.length === 1 && otherHeavy.length <= 2) {
          // Carboxylate R-C(=O)[O-] / H-C(=O)[O-] (pKaH ≈ 4.76)
          pkaConjAcid = Math.max(pkaConjAcid ?? -99, 4.76);
          isIonicSalt = true;
        } else if (oSingleNbs.some((e) => {
          const oAdj = adj.get(e.to) ?? [];
          return oAdj.some((oe) => oe.to !== a.id && amap.get(oe.to)?.atomic_num === 8 && hasHydrogenOn(oe.to));
        })) {
          // Peroxyacid R-C(=O)-O-OH (如 mCPBA, 过氧乙酸，pKa ≈ 7.6)
          isPeroxyacid = true;
          oxidantE0V = Math.max(oxidantE0V ?? -99, 1.5);
          pkaAcid = Math.min(pkaAcid ?? 99, 7.6);
          containsProticOrWater = true;
        } else if (otherHeavy.some((e) => {
          const z = amap.get(e.to)?.atomic_num;
          return z === 17 || z === 35;
        })) {
          // Acyl chloride / bromide: R-C(=O)-Cl/Br
          isAcylHalide = true;
          waterSensitiveHalide = true;
        } else if (oSingleNbs.some((e) => {
          const oAdj = adj.get(e.to) ?? [];
          return oAdj.some((oe) => oe.to !== a.id && amap.get(oe.to)?.atomic_num === 6 &&
            (adj.get(oe.to) ?? []).some((ce) => ce.order === 2 && amap.get(ce.to)?.atomic_num === 8));
        })) {
          // Acid anhydride: R-C(=O)-O-C(=O)-R'
          isAnhydride = true;
        } else if (otherHeavy.every((e) => amap.get(e.to)?.atomic_num === 6)) {
          // Pure aldehyde or ketone (carbonyl C only bonded to C and/or H)
          hasAldehydeOrKetone = true;
        }
      } else if (!isAtomAromatic(a.id) && nbs.every((e) => e.order === 1)) {
        // sp3 carbon: check SN2 alkyl halide (exactly 1 Cl/Br/I, <= 2 carbon neighbors)
        const halNbs = heavyNbs.filter((e) => {
          const z = amap.get(e.to)?.atomic_num;
          return z === 17 || z === 35 || z === 53;
        });
        const cNbs = heavyNbs.filter((e) => amap.get(e.to)?.atomic_num === 6);
        const hasAlphaPolyFluorine = cNbs.some((ce) => {
          const fCount = (adj.get(ce.to) ?? []).filter((fe) => amap.get(fe.to)?.atomic_num === 9).length;
          return fCount >= 2;
        });
        if (halNbs.length === 1 && cNbs.length <= 2 && heavyNbs.length === halNbs.length + cNbs.length && !hasAlphaPolyFluorine) {
          hasSn2AlkylHalide = true;
          sn2LeavingHalogenZ = amap.get(halNbs[0].to)?.atomic_num ?? null;
        }
      }
    }

    // 4f. Oxygen functional groups (OH acids/alcohols/phenols, ethers)
    if (a.atomic_num === 8 && a.formal_charge === 0 && hasH) {
      containsProticOrWater = true;
      const cNb = nbs.find((e) => amap.get(e.to)?.atomic_num === 6);
      if (cNb) {
        const cAtom = amap.get(cNb.to)!;
        const cAdj = adj.get(cNb.to) ?? [];
        const isCooh = cAdj.some((e) => e.order >= 2 && e.to !== a.id && amap.get(e.to)?.atomic_num === 8);
        if (isCooh) {
          // Check alpha-halogens (e.g. CF3COOH)
          const alphaC = cAdj.find((e) => amap.get(e.to)?.atomic_num === 6);
          const alphaHalCount = alphaC
            ? (adj.get(alphaC.to) ?? []).filter((e) => {
                const z = amap.get(e.to)?.atomic_num;
                return z === 9 || z === 17;
              }).length
            : 0;
          const pka = !alphaC ? 3.75 : alphaHalCount >= 3 ? 0.23 : alphaHalCount === 2 ? 1.25 : alphaHalCount === 1 ? 2.86 : 4.76;
          pkaAcid = Math.min(pkaAcid ?? 99, pka);
        } else if (isAtomAromatic(cAtom.id)) {
          // Phenol Ar-OH (孤对电子与苯环共轭，无催化亲核性较弱)
          pkaAcid = Math.min(pkaAcid ?? 99, 10.0);
          isAcylNucleophile = true;
          upgradeAcylNu('phenol_aniline');
        } else {
          // Alcohol R-OH
          pkaAcid = Math.min(pkaAcid ?? 99, 15.5);
          isAcylNucleophile = true;
          hasAlcoholOh = true;
          upgradeAcylNu('alcohol');
        }
      }
    }
    if (a.atomic_num === 8 && !hasH && nbs.filter((e) => amap.get(e.to)?.atomic_num === 6).length === 2 && !hasUnsat) {
      isEtherSolvent = true;
      // 环状醚（如 THF）位阻小、孤对电子暴露，共轭酸 pKaH ≈ -2.1；无环醚（如 Et2O）≈ -3.5
      const inRing = g.bonds.length >= g.atoms.length;
      pkaConjAcid = Math.max(pkaConjAcid ?? -99, inRing ? -2.1 : -3.5);
    }

    // 4g. Sulfur functional groups (thiols R-SH / Ar-SH)
    if (a.atomic_num === 16 && a.formal_charge === 0 && hasH && heavyNbs.some((e) => amap.get(e.to)?.atomic_num === 6)) {
      containsProticOrWater = true;
      pkaAcid = Math.min(pkaAcid ?? 99, 10.0);
      isAcylNucleophile = true;
      upgradeAcylNu('alcohol');
    }

    // 4h. Nitrogen functional groups (amines, pyridines, amidines/DBU, oximes, sulfonamides)
    if (a.atomic_num === 7 && a.formal_charge === 0) {
      const isAmide = heavyNbs.some((e) => {
        const c = amap.get(e.to);
        return c?.atomic_num === 6 && (adj.get(c.id) ?? []).some((ce) => ce.order === 2 && (amap.get(ce.to)?.atomic_num === 8 || amap.get(ce.to)?.atomic_num === 16));
      });
      const isSulfonamideOrPhosphoramide = heavyNbs.some((e) => {
        const nb = amap.get(e.to);
        if (!nb) return false;
        if (nb.atomic_num === 16) {
          return (adj.get(nb.id) ?? []).filter((se) => se.order === 2 && amap.get(se.to)?.atomic_num === 8).length >= 2;
        }
        if (nb.atomic_num === 15) {
          return (adj.get(nb.id) ?? []).some((pe) => pe.order === 2 && amap.get(pe.to)?.atomic_num === 8);
        }
        return false;
      });
      if (isAmide || isSulfonamideOrPhosphoramide) {
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, isSulfonamideOrPhosphoramide ? -6.0 : -0.5);
      }
      if (isAtomAromatic(a.id) && !hasH && heavyNbs.length === 2) {
        // 区分吡啶 (pKaH ≈ 5.2)、咪唑 (≈ 6.95) 与强吸电子/多氮杂芳环（嘧啶/吡嗪/哒嗪 ≈ 0.6–1.3、噁唑/噻唑 ≈ 0.8–2.5、邻位卤代/萘啶酮 ≈ 1.0–1.5）
        let ringPath: number[] | null = null;
        const findAromRing = (curr: number, path: number[]) => {
          if (ringPath) return;
          for (const e of adj.get(curr) ?? []) {
            if (e.to === a.id && (path.length === 5 || path.length === 6)) {
              ringPath = [...path];
              return;
            }
            if (path.length < 6 && !path.includes(e.to) && isAtomAromatic(e.to)) {
              findAromRing(e.to, [...path, e.to]);
            }
          }
        };
        findAromRing(a.id, [a.id]);
        let aromNPkaH = 5.2;
        let canCatalyzeAcylation = true;
        if (ringPath) {
          const rp: number[] = ringPath;
          const ringNs = rp.filter((id) => amap.get(id)?.atomic_num === 7);
          const ringOS = rp.filter((id) => {
            const z = amap.get(id)?.atomic_num;
            return z === 8 || z === 16;
          });
          const hasOrthoHalogenOrO = heavyNbs.some((e) =>
            (adj.get(e.to) ?? []).some((ne) => {
              if (ne.to === a.id || rp.includes(ne.to)) return false;
              const nz = amap.get(ne.to)?.atomic_num;
              return nz === 9 || nz === 17 || nz === 35 || nz === 8 || nz === 7;
            })
          );
          if (rp.length === 6 && ringNs.length >= 2) {
            // 嘧啶/吡嗪/哒嗪/三嗪：多氮六元芳环碱性极弱 (pKaH ≈ 0.6–1.3)
            aromNPkaH = 1.3;
            canCatalyzeAcylation = false;
          } else if (rp.length === 5 && ringOS.length >= 1) {
            // 噁唑/噻唑类：pKaH ≈ 0.8–2.5
            aromNPkaH = 1.5;
            canCatalyzeAcylation = false;
          } else if (rp.length === 5 && ringNs.length === 2 && ringNs.some((id) => id !== a.id && hasHydrogenOn(id))) {
            // 咪唑类：pKaH ≈ 6.95
            aromNPkaH = 6.95;
          } else if (hasOrthoHalogenOrO) {
            // 邻位卤代吡啶、2-羟基/2-烷氧基吡啶或萘啶酮并环（如萘啶酸）：pKaH 显著降低
            aromNPkaH = 1.2;
            canCatalyzeAcylation = false;
          }
        }
        pkaConjAcid = Math.max(pkaConjAcid ?? -99, aromNPkaH);
        if (canCatalyzeAcylation) isAcylationCatalyst = true;
      } else if (!isAtomAromatic(a.id) && !isAmide && !isSulfonamideOrPhosphoramide) {
        const doubleC = nbs.find((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 6);
        if (doubleC) {
          // Oxime (C=N-OH / C=N-OR, pKaH ≈ 1.0–1.8) & hydrazone (C=N-N, pKaH ≈ 2.5) are far weaker bases than aliphatic imines (pKaH ≈ 7.0)
          const isOxime = heavyNbs.some((e) => amap.get(e.to)?.atomic_num === 8);
          const isHydrazone = heavyNbs.some((e) => amap.get(e.to)?.atomic_num === 7);
          if (isOxime) {
            pkaConjAcid = Math.max(pkaConjAcid ?? -99, 1.0);
          } else if (isHydrazone) {
            pkaConjAcid = Math.max(pkaConjAcid ?? -99, 2.5);
          } else {
            // Check amidine motif N=C-N (e.g. DBU)
            const cAdj = adj.get(doubleC.to) ?? [];
            const hasSecondN = cAdj.some((e) => e.to !== a.id && amap.get(e.to)?.atomic_num === 7);
            pkaConjAcid = Math.max(pkaConjAcid ?? -99, hasSecondN ? 13.5 : 7.0);
          }
        } else if (!nbs.some((e) => e.order >= 2)) {
          // 羟胺 / O-磺酰基羟胺 / O-酰基羟胺 (N–O–SO2– / N–O–C(=O)–) 碱性极弱，绝非脂肪胺 (10.5)
          const oNb = heavyNbs.find((e) => amap.get(e.to)?.atomic_num === 8);
          if (oNb) {
            const oNbs = adj.get(oNb.to) ?? [];
            const isOAcylOrSulfonyl = oNbs.some((oe) => {
              if (oe.to === a.id) return false;
              const oz = amap.get(oe.to)?.atomic_num;
              if (oz === 16 || oz === 15 || oz === 6) {
                return (adj.get(oe.to) ?? []).some((xe) => xe.order >= 2 && amap.get(xe.to)?.atomic_num === 8);
              }
              return false;
            });
            pkaConjAcid = Math.max(pkaConjAcid ?? -99, isOAcylOrSulfonyl ? 1.0 : 5.5);
          } else {
            // Aliphatic or aromatic primary/secondary/tertiary amine
            const attachedToAromatic = heavyNbs.some((e) => isAtomAromatic(e.to));
            pkaConjAcid = Math.max(pkaConjAcid ?? -99, attachedToAromatic ? 4.6 : 10.5);
            if (hasH) {
              isAcylNucleophile = true;
              upgradeAcylNu(attachedToAromatic ? 'phenol_aniline' : 'strong');
              // Primary amine (only 1 heavy neighbor) readily condenses with aldehydes/ketones
              if (heavyNbs.length === 1 && !attachedToAromatic) {
                isCarbonylNucleophile = true;
              }
            }
            if (!attachedToAromatic) {
              isSn2Nucleophile = true;
            }
          }
        }
      }
    }

    if (Math.abs(a.formal_charge) >= 1 && [3, 11, 19, 20, 47, 56, 82].includes(a.atomic_num)) {
      isIonicSalt = true;
    }
  }

  // --- 4i. 共轭二烯、α,β-不饱和羰基/亲双烯体、软亲核试剂与环戊二烯休克尔酸性感知 ---
  for (const b of g.bonds) {
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    // 共轭二烯：非芳香 C=C-C=C（两条不共端点的 C=C 通过一条 C-C 单键相连）
    if (a1.atomic_num === 6 && a2.atomic_num === 6 && b.order === 1 && !isAtomAromatic(a1.id) && !isAtomAromatic(a2.id)) {
      const a1DblC = (adj.get(a1.id) ?? []).some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 6 && !isAtomAromatic(e.to));
      const a2DblC = (adj.get(a2.id) ?? []).some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 6 && !isAtomAromatic(e.to));
      if (a1DblC && a2DblC) hasConjugatedDiene = true;
      // α,β-不饱和羰基/腈（吸电子亲双烯体 / Michael 受体）：非芳香 C=C 连 C=O 或 C#N
      const a1Ewg = (adj.get(a1.id) ?? []).some((e) => (e.order === 2 && amap.get(e.to)?.atomic_num === 8) || (e.order === 3 && amap.get(e.to)?.atomic_num === 7));
      const a2Ewg = (adj.get(a2.id) ?? []).some((e) => (e.order === 2 && amap.get(e.to)?.atomic_num === 8) || (e.order === 3 && amap.get(e.to)?.atomic_num === 7));
      if ((a1DblC && a2Ewg) || (a2DblC && a1Ewg)) hasEnoneDienophile = true;
    }
  }
  // 环戊二烯（5元环 2 双键 + 1 CH2）：去质子化生成 6π Hückel 芳香环戊二烯负离子，酸性反常增强（pKa ≈ 16）
  if (formula === 'C5H6' && hasConjugatedDiene) {
    pkaAcid = Math.min(pkaAcid ?? 99, 16.0);
  }
  // 软共轭亲核试剂（硫醇/硫醇盐/氰化物/二级胺）偏好 1,4-Michael 前线轨道控制加成
  if (g.atoms.some((a) => (a.atomic_num === 16 && (a.formal_charge < 0 || hasHydrogenOn(a.id))) || (a.atomic_num === 6 && a.formal_charge === -1 && (adj.get(a.id) ?? []).some((e) => e.order === 3 && amap.get(e.to)?.atomic_num === 7)))) {
    isSoftConjugateNucleophile = true;
  }

  // --- 5. Reactive donor/acceptor sites (for Layer 1 curved-arrow proposer) ---
  const donorSites: ReactiveSiteLocal[] = [];
  const acceptorSites: ReactiveSiteLocal[] = [];
  for (const a of g.atoms) {
    const nbs = adj.get(a.id) ?? [];
    const heavyNbsLocal = nbs.filter((e) => amap.get(e.to)?.atomic_num !== 1);
    const bondOrderSum = nbs.reduce((s, e) => s + e.order, 0) + (a.implicit_h || 0);
    const en = paulingEn(a.atomic_num);
    let deltaPol = 0;
    for (const e of nbs) {
      const nb = amap.get(e.to);
      if (nb) deltaPol += (paulingEn(nb.atomic_num) - en) * e.order;
    }

    // 孤对电子供体校验：高价硫/磷（如 H2SO4 中 6 价 S、磷酸中 5 价 P）无孤对电子，禁止列入孤对电子亲核中心
    const hasLonePair =
      (a.atomic_num === 7 && bondOrderSum <= 3) ||
      (a.atomic_num === 8 && bondOrderSum <= 2) ||
      (a.atomic_num === 15 && bondOrderSum <= 3) ||
      (a.atomic_num === 16 && bondOrderSum <= 4 && heavyNbsLocal.filter((e) => amap.get(e.to)?.atomic_num === 8).length <= 1);

    const isSulfoxideO =
      a.atomic_num === 8 &&
      heavyNbsLocal.some((e) => {
        const sAtom = amap.get(e.to);
        if (!sAtom || sAtom.atomic_num !== 16) return false;
        const sNbs = (adj.get(sAtom.id) ?? []).filter((se) => amap.get(se.to)?.atomic_num !== 1);
        return sNbs.filter((se) => amap.get(se.to)?.atomic_num === 8).length === 1;
      });

    if (a.formal_charge < 0) {
      donorSites.push({ atomId: a.id, atomicNum: a.atomic_num, role: 'anionic_donor', score: 0.95, rationale: '负电荷亲核中心' });
    } else if ([7, 8, 15, 16].includes(a.atomic_num) && a.formal_charge === 0 && hasLonePair) {
      const score = isSulfoxideO
        ? 0.88
        : a.atomic_num === 15
          ? 0.85
          : a.atomic_num === 7
            ? 0.82
            : a.atomic_num === 16
              ? 0.72
              : 0.68;
      donorSites.push({
        atomId: a.id,
        atomicNum: a.atomic_num,
        role: 'lone_pair_donor',
        score,
        rationale: isSulfoxideO ? '亚砜氧孤对电子碱中心' : '孤对电子亲核中心',
      });
    } else if (a.atomic_num === 6 && nbs.some((e) => e.order >= 2 && amap.get(e.to)?.atomic_num === 6)) {
      let piScore = 0.60;
      let piRationale = 'π 键富电子碳中心';
      // 芳环给电子基（EDG：烷基/-OH/-OR/-NR2）与吸电子基（EWG）邻/间/对位定位权重区分
      const hasAvailableH = (a.implicit_h ?? 0) > 0 || nbs.some((e) => amap.get(e.to)?.atomic_num === 1);
      if (hasAvailableH) {
        // 寻找包含当前碳的 6 元交替双键碳环
        let ring6: number[] | null = null;
        const dfs6 = (curr: number, path: number[]) => {
          if (ring6) return;
          for (const e of adj.get(curr) ?? []) {
            if (e.to === a.id && path.length === 6) {
              let dbl = 0;
              for (let i = 0; i < 6; i++) {
                const be = (adj.get(path[i]) ?? []).find((x) => x.to === path[(i + 1) % 6]);
                if (be && be.order === 2) dbl++;
              }
              if (dbl === 3) { ring6 = [...path]; return; }
            }
            if (path.length < 6 && !path.includes(e.to) && amap.get(e.to)?.atomic_num === 6) {
              dfs6(e.to, [...path, e.to]);
            }
          }
        };
        dfs6(a.id, [a.id]);
        if (ring6) {
          const r6: number[] = ring6;
          const rSet = new Set<number>(r6);
          let edgBoost = 0;
          let ewgPenalty = 0;
          let posTag = '';
          for (let i = 1; i < 6; i++) {
            const cid = r6[i];
            const exts = (adj.get(cid) ?? []).filter((e) => !rSet.has(e.to) && amap.get(e.to)?.atomic_num !== 1);
            for (const ext of exts) {
              const nb = amap.get(ext.to);
              if (!nb) continue;
              const nbEdges = adj.get(nb.id) ?? [];
              const hasDblHetero = nbEdges.some((e) => e.to !== cid && e.order >= 2 && (amap.get(e.to)?.atomic_num === 8 || amap.get(e.to)?.atomic_num === 7));
              const dist = Math.min(i, 6 - i); // 1=邻位, 2=间位, 3=对位
              const isEdg =
                (nb.atomic_num === 6 && !hasDblHetero && !nbEdges.some((e) => e.order === 3)) ||
                ((nb.atomic_num === 8 || nb.atomic_num === 7) && !hasDblHetero && nb.formal_charge <= 0);
              const isEwg = hasDblHetero || nb.atomic_num === 16 || (nb.atomic_num === 7 && nb.formal_charge > 0);
              if (isEdg) {
                if (dist === 3) { edgBoost = Math.max(edgBoost, 0.16); posTag = '对位'; }
                else if (dist === 1) { edgBoost = Math.max(edgBoost, 0.11); if (posTag !== '对位') posTag = '邻位'; }
                else if (dist === 2) { edgBoost = Math.min(edgBoost, -0.08); if (!posTag) posTag = '间位'; }
              } else if (isEwg) {
                if (dist === 1 || dist === 3) ewgPenalty = Math.max(ewgPenalty, 0.12);
              }
            }
          }
          if (edgBoost !== 0 || ewgPenalty !== 0) {
            piScore = Math.max(0.35, Math.min(0.88, piScore + edgBoost - ewgPenalty));
            if (posTag === '对位') piRationale = '给电子基活化对位 π 富电子碳中心';
            else if (posTag === '邻位') piRationale = '给电子基活化邻位 π 富电子碳中心';
            else if (posTag === '间位') piRationale = '芳环间位 π 碳中心（未受共振活化）';
          }
        }
      }
      donorSites.push({ atomId: a.id, atomicNum: a.atomic_num, role: 'pi_donor', score: piScore, rationale: piRationale });
    }

    // 显式/隐式酸性氢（按原子局域官能团酸性打分，杜绝多官能团分子中误把脂肪胺 N-H 当作羧酸 -COOH 脱质子）
    const heavyNbsForAcid = nbs.filter((e) => (amap.get(e.to)?.atomic_num ?? 0) > 1);
    const isCationicProtonDonor =
      a.formal_charge > 0 && [7, 8, 15, 16].includes(a.atomic_num) && hasHydrogenOn(a.id);
    const isOxoAcidOH =
      a.atomic_num === 8 &&
      a.formal_charge === 0 &&
      hasHydrogenOn(a.id) &&
      heavyNbsForAcid.some((e) => {
        const nb = amap.get(e.to);
        if (!nb || ![6, 7, 15, 16, 17, 35, 53].includes(nb.atomic_num)) return false;
        const nbEdges = adj.get(nb.id) ?? [];
        return nbEdges.some((ne) => ne.to !== a.id && ne.order >= 2 && amap.get(ne.to)?.atomic_num === 8);
      });
    const isInorganicHX =
      [9, 17, 35, 53].includes(a.atomic_num) && a.formal_charge === 0 && heavyNbsForAcid.length === 0 && hasHydrogenOn(a.id);
    const isPhenolicOrEnolOH =
      a.atomic_num === 8 &&
      a.formal_charge === 0 &&
      hasHydrogenOn(a.id) &&
      heavyNbsForAcid.some((e) => {
        const nb = amap.get(e.to);
        if (!nb || nb.atomic_num !== 6) return false;
        return Boolean(nb.is_aromatic) || (adj.get(nb.id) ?? []).some((ne) => ne.order >= 2 && amap.get(ne.to)?.atomic_num === 6);
      });
    const isThiolSH = a.atomic_num === 16 && a.formal_charge === 0 && hasHydrogenOn(a.id);
    const isAcidicNH =
      a.atomic_num === 7 &&
      a.formal_charge === 0 &&
      hasHydrogenOn(a.id) &&
      heavyNbsForAcid.some((e) => {
        const nb = amap.get(e.to);
        if (!nb) return false;
        if (nb.atomic_num === 7 && heavyNbsForAcid.length === 1) return true; // HN3
        const nbEdges = adj.get(nb.id) ?? [];
        if (nb.atomic_num === 6 && nbEdges.some((ne) => ne.order >= 2 && amap.get(ne.to)?.atomic_num === 16)) return true; // HNCS
        if (nb.atomic_num === 6 && nbEdges.some((ne) => ne.order >= 2 && amap.get(ne.to)?.atomic_num === 8)) return true; // imide/amide
        if (nb.atomic_num === 16 && nbEdges.some((ne) => ne.order >= 2 && amap.get(ne.to)?.atomic_num === 8)) return true; // sulfonamide
        return false;
      });
    const isPlainAlcoholOH = a.atomic_num === 8 && a.formal_charge === 0 && hasHydrogenOn(a.id);

    const localProtonScore =
      isInorganicHX
        ? 0.97
        : isOxoAcidOH
          ? (pkaAcid !== null && pkaAcid <= 0 ? 0.98 : 0.95)
          : isCationicProtonDonor
            ? 0.93
            : isPhenolicOrEnolOH
              ? 0.86
              : isThiolSH
                ? 0.84
                : isAcidicNH
                  ? 0.80
                  : isPlainAlcoholOH && pkaAcid !== null && pkaAcid <= 11
                    ? 0.72
                    : a.atomic_num === 7 && a.is_aromatic && hasHydrogenOn(a.id) && pkaAcid !== null && pkaAcid <= 6
                      ? 0.76
                      : 0;

    if (localProtonScore > 0) {
      const explicitHs = nbs.filter((e) => amap.get(e.to)?.atomic_num === 1);
      if (explicitHs.length > 0) {
        for (const eh of explicitHs) {
          acceptorSites.push({
            atomId: eh.to,
            atomicNum: 1,
            role: 'acidic_proton',
            score: localProtonScore,
            rationale: isCationicProtonDonor ? '正电荷共轭酸质子（σ* X–H 质子转移受体）' : '酸性活性质子（质子转移受体）',
          });
        }
      } else if (a.implicit_h > 0) {
        acceptorSites.push({
          atomId: a.id,
          atomicNum: 1,
          role: 'acidic_proton',
          score: localProtonScore,
          rationale: isCationicProtonDonor ? '正电荷共轭酸质子（σ* X–H 质子转移受体）' : '酸性活性质子（质子转移受体）',
          displayLabel: `H(酸性${a.element || elementByNum(a.atomic_num).symbol}#${a.id}-H)`,
        });
      }
    }

    // 基于价键与轨道可及性判定亲电受体：
    // 第二周期原子（B/C/N/O/F）仅当八隅体未满（如碳正离子、缺电子硼）或具有可向高电负性配位原子偏移的 π* 键（如 NO2+、C=O、N=N）时，
    // 才具备可接受电子对的空轨道；饱和四配位第二周期正离子中心（如 PyH+、R4N+、NH4+）无空价轨道，不作为直接成键亲电中心。
    const ownEn = paulingEn(a.atomic_num);
    const hasPushablePiBond = !a.is_aromatic && nbs.some((e) => {
      if (e.order < 2) return false;
      const partner = amap.get(e.to);
      return partner ? paulingEn(partner.atomic_num) >= ownEn - 0.05 : false;
    });
    const is2ndPeriod = a.atomic_num >= 5 && a.atomic_num <= 9;
    const hasOpenAcceptorOrbital = !is2ndPeriod || bondOrderSum <= 3.05 || hasPushablePiBond;
    const elemInfo = elementByNum(a.atomic_num);

    // 四面体含氧酸中心硫（如 H2SO4/HSO4-，连接 4 个氧）受位阻与强酸质子优先效应屏蔽，不作为高活性亲核攻击直接取代位点；
    // 但在 H2SO4 中保留较低基础分值的亲电磺酰硫位点，供芳环 π 体系在 SEAr 磺化路径中作为亲电进攻受体（经 H3SO4+/SO3 活化）。
    const isShieldedOxoacidCenter =
      (a.atomic_num === 16 || a.atomic_num === 15) &&
      heavyNbsLocal.filter((e) => amap.get(e.to)?.atomic_num === 8).length >= 4;

    if (elemInfo.is_transition_metal) {
      // 高价过渡金属空 d 轨道 / M=O π* 亲电与氧化中心（如 Cr(VI)、Mn(VII)、Fe(III)、Ti(IV) 等）
      const oxHalBondOrder = heavyNbsLocal.reduce((acc, e) => {
        const nbZ = amap.get(e.to)?.atomic_num ?? 0;
        return [8, 9, 17, 35, 53].includes(nbZ) ? acc + e.order : acc;
      }, 0);
      if (oxHalBondOrder >= 3 || a.formal_charge >= 2) {
        acceptorSites.push({
          atomId: a.id,
          atomicNum: a.atomic_num,
          role: 'polarized_electrophile',
          score: Math.min(0.95, 0.70 + oxHalBondOrder * 0.04 + Math.max(0, a.formal_charge) * 0.05),
          rationale: '高价过渡金属空 d 轨道 / M=O π* 亲电氧化中心',
        });
      }
    } else if (a.formal_charge > 0 && [6, 7, 15, 16].includes(a.atomic_num) && hasOpenAcceptorOrbital) {
      acceptorSites.push({ atomId: a.id, atomicNum: a.atomic_num, role: 'cationic_acceptor', score: 0.95, rationale: '正电荷亲电中心（含空轨道/可极化 π*）' });
    } else if (
      isPeroxyacid &&
      a.atomic_num === 8 &&
      a.formal_charge === 0 &&
      hasHydrogenOn(a.id) &&
      heavyNbsLocal.length === 1 &&
      amap.get(heavyNbsLocal[0].to)?.atomic_num === 8
    ) {
      // 过氧酸末端 -O-OH 的亲电氧（烯烃环氧化/亲核氧转移核心受攻位点）
      acceptorSites.push({
        atomId: a.id,
        atomicNum: 8,
        role: 'peroxy_electrophile',
        score: 0.94,
        rationale: '过氧酸末端亲电氧（弱 O–O σ* 反键轨道氧转移中心）',
      });
    } else if (!isShieldedOxoacidCenter && deltaPol > 0.65 && [6, 15, 16].includes(a.atomic_num)) {
      acceptorSites.push({ atomId: a.id, atomicNum: a.atomic_num, role: 'polarized_electrophile', score: Math.min(0.92, 0.60 + deltaPol * 0.15), rationale: '高极化缺电子中心' });
    } else if (
      (formula === 'H2O4S' || formula === 'H2SO4') &&
      a.atomic_num === 16 &&
      heavyNbsLocal.filter((e) => amap.get(e.to)?.atomic_num === 8).length >= 4
    ) {
      acceptorSites.push({
        atomId: a.id,
        atomicNum: 16,
        role: 'polarized_electrophile',
        score: 0.56,
        rationale: '浓硫酸亲电磺酰硫中心（经脱水/质子化生成 HSO₃⁺ / SO₃）',
      });
    }
  }
  if (
    isPolarizableHalogenElectrophile ||
    (g.atoms.length === 2 && g.atoms.every((at) => [17, 35, 53].includes(at.atomic_num)))
  ) {
    isPolarizableHalogenElectrophile = true;
    const sortedHal = [...g.atoms].sort((x, y) => y.atomic_num - x.atomic_num);
    const targetHal = sortedHal[0];
    if (targetHal && !acceptorSites.some((s) => s.atomId === targetHal.id && s.role === 'sigma_star_electrophile')) {
      acceptorSites.push({
        atomId: targetHal.id,
        atomicNum: targetHal.atomic_num,
        role: 'sigma_star_electrophile',
        score: 0.78,
        rationale: '可极化卤素低能 σ* 反键轨道亲电中心（受 N₃⁻ / CN⁻ / SCN⁻ 等拟卤素亲核进攻）',
      });
    }
  }
  const finalIsAzide = isAzide || ['N3Na', 'KN3', 'LiN3', 'HN3'].includes(formula);
  const finalIsCyanideOrSulfide = isCyanideOrSulfide || ['CNaN', 'CKN', 'CHN', 'H2S', 'Na2S'].includes(formula);
  isPseudohalideNucleophile = finalIsAzide || anions.includes('SCN-') || anions.includes('CN-') || ['CNaN', 'CKN'].includes(formula);

  // 通用主族路易斯酸中心描述符：高价缺电子中心（如 BF3/AlCl3/AsF5/SbF5/SiF4/SO3）由全吸电子配体与配位数自动识别，
  // 不依赖分子式/名称白名单；供通用给体-受体配位引擎使用。
  {
    const LEWIS_ACID_CENTERS = new Set([5, 13, 14, 15, 16, 31, 33, 50, 51]);
    const EWG_Z = new Set([7, 8, 9, 17, 35, 53]);
    for (const a of g.atoms) {
      if (!LEWIS_ACID_CENTERS.has(a.atomic_num)) continue;
      if ((a.formal_charge ?? 0) > 0) continue;
      const heavyNbs = (adj.get(a.id) ?? []).filter((e) => amap.get(e.to)?.atomic_num !== 1);
      if (heavyNbs.length < 3 || heavyNbs.length > 5) continue;
      const ewgCount = heavyNbs.filter((e) => EWG_Z.has(amap.get(e.to)!.atomic_num)).length;
      if (ewgCount < 3 || ewgCount < heavyNbs.length) continue;
      if (acceptorSites.some((site) => site.atomId === a.id && site.role !== 'polarized_electrophile')) continue;
      acceptorSites.push({
        atomId: a.id,
        atomicNum: a.atomic_num,
        role: 'lewis_acid_center',
        score: 0.82 + Math.min(0.13, (ewgCount - 3) * 0.045),
        rationale: `缺电子主族路易斯酸中心（${heavyNbs.length} 个全吸电子配体，具备空轨道/可扩张配位层）`,
      });
      isLewisAcid = true;
    }
  }

  donorSites.sort((a, b) => b.score - a.score);
  acceptorSites.sort((a, b) => b.score - a.score);

  // --- Stage 0 统一化学画像：惰性/标准溶剂、局部空间位阻非亲核碱、碳二亚胺、路易斯酸碱、强氧化剂、环状酸酐 ---
  const hasAnyCharge = g.atoms.some((a) => a.formal_charge !== 0);
  const INERT_SOLVENT_FORMULAS = new Set([
    'CHCl3', 'CCl3H', 'CH2Cl2', 'CCl2H2', 'CCl4', 'C4H8O', 'C4H8O2', 'C4H10O',
    'C7H8', 'C6H6', 'C6H14', 'C6H12', 'C5H12', 'C2H3N', 'C3H7NO', 'C2H6OS',
  ]);
  const PROTIC_STANDARD_SOLVENTS = new Set(['H2O', 'OH2', 'CH4O', 'C2H6O', 'C3H8O', 'C4H10O']);
  if (!hasAnyCharge && !isAcylHalide && !isAnhydride && !waterSensitiveHalide && !hasAldehydeOrKetone && !hasNonAromaticAlkene) {
    if (INERT_SOLVENT_FORMULAS.has(formula) && !containsProticOrWater) {
      isInertSolvent = true;
      isStandardSolvent = true;
    } else if (PROTIC_STANDARD_SOLVENTS.has(formula)) {
      isStandardSolvent = true;
    }
  }
  // 1,4-二氧六环（C4H8O2 环状双醚）也归入醚类惰性溶剂
  if (isEtherSolvent && !containsProticOrWater && !hasAnyCharge) {
    isInertSolvent = true;
    isStandardSolvent = true;
  }

  // 高空间位阻非亲核碱（如 DIPEA / 2,6-二叔丁基吡啶）：计算 N 原子 2 跳内重原子支链拥挤度
  for (const a of g.atoms) {
    if (a.atomic_num === 7 && a.formal_charge === 0 && !hasHydrogenOn(a.id)) {
      const nbs = (adj.get(a.id) ?? []).filter((e) => amap.get(e.to)?.atomic_num !== 1);
      if (nbs.length === 3 && nbs.every((e) => e.order === 1)) {
        let branchedAlphaCount = 0;
        let twoHopHeavy = 0;
        for (const e of nbs) {
          const alphaC = amap.get(e.to);
          if (!alphaC || alphaC.atomic_num !== 6) continue;
          const alphaCChildren = (adj.get(alphaC.id) ?? []).filter((ce) => ce.to !== a.id && amap.get(ce.to)?.atomic_num !== 1);
          twoHopHeavy += 1 + alphaCChildren.length;
          if (alphaCChildren.length >= 2) branchedAlphaCount += 1;
        }
        if (branchedAlphaCount >= 2 || twoHopHeavy >= 7) {
          isStericallyHinderedBase = true;
          isSn2Nucleophile = false; // 空间位阻屏蔽碳亲核取代，仅保留质子碱性
          isCarbonylNucleophile = false;
        }
      }
      if (nbs.length >= 2 && (pkaConjAcid ?? -99) >= 4.0) {
        isLewisBase = true;
      }
    }
    // 碳二亚胺 R-N=C=N-R (如 DCC / EDC / DIC)
    if (a.atomic_num === 6) {
      const dblN = (adj.get(a.id) ?? []).filter((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 7);
      if (dblN.length === 2) {
        isCarbodiimide = true;
      }
    }
    // 三配位缺电子路易斯酸 Al / B（如 DIBAL-H、BH3、AlCl3、BF3）
    if ((a.atomic_num === 13 || a.atomic_num === 5) && a.formal_charge === 0) {
      const totalCoord = (adj.get(a.id) ?? []).length + (a.implicit_h || 0);
      if (totalCoord <= 3) {
        isLewisAcid = true;
      }
    }
  }
  // 通用开壳层氧化性自由基与高氧化态氧化剂感知（零分子式硬编码，与 Rust chem-core 对齐）
  const hasElectronegativeOxAtom = g.atoms.some((a) => [7, 8, 9, 17, 35, 53].includes(a.atomic_num));
  if (isRadical && hasElectronegativeOxAtom) {
    oxidantE0V = Math.max(oxidantE0V ?? -99, 1.07);
    isStrongOxidant = true;
  }
  const hasPeroxideBond = g.bonds.some((b) => {
    if (b.order !== 1) return false;
    return amap.get(b.from)?.atomic_num === 8 && amap.get(b.to)?.atomic_num === 8;
  });
  if (hasPeroxideBond) {
    oxidantE0V = Math.max(oxidantE0V ?? -99, 1.75);
    isStrongOxidant = true;
  }
  // 禁止氢负离子/自由基/强氧化剂/路易斯酸自身被误判为惰性路易斯碱
  if (isStrongHydride || isHydrideDonor || isRadical || isStrongOxidant || isLewisAcid) {
    isLewisBase = false;
  } else if (!isLewisBase && (pkaConjAcid ?? -99) >= 4.5 && !isIonicSalt && !containsProticOrWater) {
    isLewisBase = true;
  }

  // 强氧化剂（含 DDQ/吸电子醌类、MnO4-、CrO4^2-、高价碘等）
  const quinoneCarbonyls = g.atoms.filter((a) => {
    if (a.atomic_num !== 6) return false;
    return (adj.get(a.id) ?? []).some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
  });
  const hasStrongEwg = g.atoms.some((a) => a.atomic_num === 17 || a.atomic_num === 9) ||
    g.bonds.some((b) => b.order === 3 && ((amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 7) || (amap.get(b.to)?.atomic_num === 6 && amap.get(b.from)?.atomic_num === 7)));
  if ((oxidantE0V !== null && oxidantE0V >= 0.9 && !isDioxygen) || (quinoneCarbonyls.length >= 2 && hasStrongEwg && hasNonAromaticAlkene)) {
    isStrongOxidant = true;
    if (oxidantE0V === null) oxidantE0V = 0.95;
  }

  // 环状酸酐（如马来酸酐、琥珀酸酐、邻苯二甲酸酐）
  if (isAnhydride && g.bonds.length >= g.atoms.length) {
    isStrainedAnhydride = true;
  }

  return {
    id: node.id,
    title: node.title,
    formula,
    heavyAtoms,
    carbonCount,
    oxidantE0V,
    reductantE0V,
    pkaAcid,
    pkaConjAcid,
    waterSensitiveHalide,
    containsProticOrWater,
    isWater,
    isStrongHydride,
    isHydrideDonor,
    isRadical,
    isEtherSolvent,
    isInertSolvent,
    isStandardSolvent,
    isStericallyHinderedBase,
    isCarbodiimide,
    isLewisAcid,
    isLewisBase,
    isStrongOxidant,
    isStrainedAnhydride,
    isFlammableHydrocarbon,
    isDioxygen,
    isDihydrogen,
    isDinitrogen,
    isIonicSalt,
    isAzide: finalIsAzide,
    isCyanideOrSulfide: finalIsCyanideOrSulfide,
    isPolarizableHalogenElectrophile,
    isPseudohalideNucleophile,
    isStrongAcid: pkaAcid !== null && pkaAcid <= 2.5,
    isOrganicSubstrate:
      carbonCount > 0 &&
      !['CO', 'CO2', 'CS2', 'CCl4', 'CH2O3', 'CHNaO3', 'CHKO3', 'CNa2O3', 'CK2O3', 'CCaO3', 'CMgO3', 'CBaO3', 'CNaN', 'CKN', 'CHN'].includes(
        formula
      ) &&
      !isStandardSolvent,
    isAcylHalide,
    isAnhydride,
    isAcylNucleophile,
    hasAlcoholOh,
    acylNucleophileStrength,
    isAcylationCatalyst: isAcylationCatalyst || (pkaAcid !== null && pkaAcid <= 0),
    hasSn2AlkylHalide,
    sn2LeavingHalogenZ,
    isSn2Nucleophile,
    sn2NuHalogenZ,
    hasNonAromaticAlkene,
    isAlkeneElectrophile,
    isPeroxyacid,
    hasAldehydeOrKetone,
    isCarbonylNucleophile,
    isGrignardReagent,
    cations,
    anions,
    huckelRings: huckel.rings,
    hasAromaticRing,
    hasAntiaromaticRing,
    hasConjugatedDiene,
    hasEnoneDienophile,
    isSoftConjugateNucleophile,
    fmo,
    donorSites,
    acceptorSites,
  };
}

/**
 * 一阶段（Layer 0）质子转移产物构造器：把酸性位点上的一个质子（显式 H 或隐式 H）
 * 搬到碱性位点的孤对电子上，返回 [去质子化后的酸, 质子化后的碱] 两个新图。
 * 只在两边的电荷与隐式氢都被正确更新时返回结果，否则返回 null（避免造出错误产物）。
 */
export function buildProtonTransferProductsLocal(
  acidGraph: ChemGraph,
  acidProtonAtomId: number,
  baseGraph: ChemGraph,
  baseAcceptorAtomId: number,
  /** 是否把碱图中的旁观金属阳离子转移给共轭碱成盐（如 Na+ 与羧酸根配对） */
  pairSpectatorCationsWithAcid = true
): [ChemGraph, ChemGraph] | null {
  const acid = cloneGraph(acidGraph);
  const base = cloneGraph(baseGraph);

  // --- 酸：去掉一个质子 ---
  const acidAtom = acid.atoms.find((a) => a.id === acidProtonAtomId);
  if (!acidAtom) return null;
  const acidAdj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of acid.atoms) acidAdj.set(a.id, []);
  for (const b of acid.bonds) {
    acidAdj.get(b.from)?.push({ to: b.to, order: b.order });
    acidAdj.get(b.to)?.push({ to: b.from, order: b.order });
  }
  const explicitH = (acidAdj.get(acidAtom.id) ?? []).find(
    (e) => acid.atoms.find((a) => a.id === e.to)?.atomic_num === 1
  );
  if (explicitH) {
    // 显式 H：删掉该原子与键
    acid.bonds = acid.bonds.filter((b) => b.from !== explicitH.to && b.to !== explicitH.to);
    acid.atoms = acid.atoms.filter((a) => a.id !== explicitH.to);
    acidAtom.formal_charge = (acidAtom.formal_charge ?? 0) - 1;
  } else if ((acidAtom.implicit_h ?? 0) > 0) {
    acidAtom.implicit_h = (acidAtom.implicit_h ?? 0) - 1;
    acidAtom.formal_charge = (acidAtom.formal_charge ?? 0) - 1;
  } else {
    // 既没有显式 H 也没有隐式 H：不能安全去质子化
    return null;
  }

  // --- 碱：接受一个质子 ---
  const baseAtom = base.atoms.find((a) => a.id === baseAcceptorAtomId);
  if (!baseAtom) return null;
  baseAtom.implicit_h = (baseAtom.implicit_h ?? 0) + 1;
  baseAtom.formal_charge = (baseAtom.formal_charge ?? 0) + 1;

  // 重新感知价层（不重新计算隐式氢，保留我们刚设的值）
  const acidFinal = analyzeGraphLocal(acid, false).graph;
  const baseFinal = analyzeGraphLocal(base, false).graph;
  // 校验电荷守恒（总电荷必须守恒）
  const sumCharge = (g: ChemGraph) => g.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
  const before = sumCharge(acidGraph) + sumCharge(baseGraph);
  const after = sumCharge(acidFinal) + sumCharge(baseFinal);
  if (before !== after) return null;

  // 旁观金属阳离子（如 Na+/K+/Li+）应当与共轭碱配对成盐，
  // 而不是留在中性化后的碱那一侧（否则会得到 "H2O + Na+" 这种畸变片段）。
  if (pairSpectatorCationsWithAcid && (acidAtom.formal_charge ?? 0) < 0) {
    const isAlkaliOrAlkaline = (z: number) => [3, 4, 11, 12, 19, 20, 37, 38, 55, 56].includes(z);
    const freeCations = baseFinal.atoms.filter((a) => isAlkaliOrAlkaline(a.atomic_num) && (a.formal_charge ?? 0) > 0);
    if (freeCations.length > 0) {
      const moved = baseFinal.atoms.filter((a) => freeCations.includes(a));
      baseFinal.atoms = baseFinal.atoms.filter((a) => !freeCations.includes(a));
      // 补回坐标避免重叠：给酸图里新加的阳离子一个偏移位
      const maxX = acidFinal.atoms.reduce((m, a) => Math.max(m, a.pos_2d?.[0] ?? 0), 0);
      moved.forEach((a, i) => {
        a.pos_2d = [maxX + 60 + i * 30, 20];
        acidFinal.atoms.push(a);
      });
      // 保留电荷守恒（只是搬运，不变电荷）
    }
  }
  return [acidFinal, baseFinal];
}

const SOLVENT_LABELS: Record<SandboxSolvent, string> = {
  neat: '无溶剂',
  water: '水 H₂O',
  ccl4: '四氯化碳 CCl₄',
  dcm: '二氯甲烷 DCM',
  anhydrous_thf: '无水 THF',
  toluene: '甲苯 Toluene',
  acetonitrile: '乙腈 MeCN',
  dmso: 'DMSO',
  dmf: 'DMF',
  protic_alcohol: '醇相 ROH',
  liquid_nh3: '液氨 NH₃(l)',
};

export interface SolventRecommendationOptions {
  tempK?: number;
  pressureBar?: number;
  wavelengthNm?: number | null;
  lightMode?: 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc' | 'uv';
}

interface SolventPhysProp {
  mpK: number;
  bp1AtmK: number;
  dHvapKjMol: number;
  uvCutoffNm: number;
  solvesIonic: number;
  solvesPolarOrg: number;
  solvesNonpolar: number;
  polarAprotic: boolean;
  protic: boolean;
}

const SOLVENT_PHYS_PROPS: Record<Exclude<SandboxSolvent, 'neat'>, SolventPhysProp> = {
  water:          { mpK: 273.15, bp1AtmK: 373.15, dHvapKjMol: 40.65, uvCutoffNm: 190, solvesIonic: 10, solvesPolarOrg: 5,  solvesNonpolar: 0,  polarAprotic: false, protic: true  },
  protic_alcohol: { mpK: 159.05, bp1AtmK: 351.44, dHvapKjMol: 38.56, uvCutoffNm: 205, solvesIonic: 5,  solvesPolarOrg: 9,  solvesNonpolar: 4,  polarAprotic: false, protic: true  },
  acetonitrile:   { mpK: 229.35, bp1AtmK: 354.75, dHvapKjMol: 33.23, uvCutoffNm: 190, solvesIonic: 6,  solvesPolarOrg: 9,  solvesNonpolar: 5,  polarAprotic: true,  protic: false },
  dmf:            { mpK: 212.15, bp1AtmK: 426.15, dHvapKjMol: 46.89, uvCutoffNm: 268, solvesIonic: 8,  solvesPolarOrg: 10, solvesNonpolar: 5,  polarAprotic: true,  protic: false },
  dmso:           { mpK: 291.67, bp1AtmK: 462.15, dHvapKjMol: 52.89, uvCutoffNm: 268, solvesIonic: 9,  solvesPolarOrg: 10, solvesNonpolar: 4,  polarAprotic: true,  protic: false },
  anhydrous_thf:  { mpK: 164.65, bp1AtmK: 339.15, dHvapKjMol: 31.99, uvCutoffNm: 212, solvesIonic: 4,  solvesPolarOrg: 9,  solvesNonpolar: 8,  polarAprotic: true,  protic: false },
  dcm:            { mpK: 176.45, bp1AtmK: 312.75, dHvapKjMol: 28.06, uvCutoffNm: 233, solvesIonic: 1,  solvesPolarOrg: 9,  solvesNonpolar: 9,  polarAprotic: false, protic: false },
  toluene:        { mpK: 178.15, bp1AtmK: 383.75, dHvapKjMol: 38.01, uvCutoffNm: 285, solvesIonic: 0,  solvesPolarOrg: 7,  solvesNonpolar: 10, polarAprotic: false, protic: false },
  ccl4:           { mpK: 250.25, bp1AtmK: 349.85, dHvapKjMol: 30.00, uvCutoffNm: 265, solvesIonic: 0,  solvesPolarOrg: 6,  solvesNonpolar: 10, polarAprotic: false, protic: false },
  liquid_nh3:     { mpK: 195.42, bp1AtmK: 239.81, dHvapKjMol: 23.35, uvCutoffNm: 195, solvesIonic: 7,  solvesPolarOrg: 5,  solvesNonpolar: 2,  polarAprotic: false, protic: true  },
};

function boilingPointAtPressureK(prop: SolventPhysProp, pressureBar: number): number {
  const p = Math.max(1e-4, Math.min(1e4, Number.isFinite(pressureBar) ? pressureBar : 1.0));
  if (Math.abs(p - 1.0) < 1e-4) return prop.bp1AtmK;
  const invT = 1 / prop.bp1AtmK - (8.31446e-3 * Math.log(p)) / prop.dHvapKjMol;
  if (invT <= 1e-4) return 2000;
  return 1 / invT;
}

/**
 * 物理化学四阶段溶剂推荐引擎（无单物质补丁，全局适用）：
 * Stage 0: 无需溶剂体系识别（固相热分解/干法催化、气相/气-固相多相催化、严禁同锅体系 → neat）
 * Stage 1: 反应性排除（剔除会与反应物发生副反应/水解/氧化/爆炸的溶剂）
 * Stage 2: 温度 T、压力 P（Clausius-Clapeyron 液相温区）与光照 λ（UV 截止波长）可行性筛选
 * Stage 3: 对剩余可行溶剂按「多反应物共溶度 + 机理动力学匹配」打分并输出最优推荐与备选
 */
export function recommendOptimalSolvent(
  nodes: CanvasNode[],
  tempKOrOpts?: number | SolventRecommendationOptions
): SolventRecommendation {
  if (nodes.length === 0) {
    return {
      solvent: 'neat',
      label: '无溶剂',
      reason: '未选中反应物，默认无溶剂体系',
      avoidSolvents: [],
      alternatives: [],
      safetyWarnings: [],
    };
  }
  const opts: SolventRecommendationOptions =
    typeof tempKOrOpts === 'number' ? { tempK: tempKOrOpts } : (tempKOrOpts ?? {});
  const tempK = opts.tempK !== undefined && Number.isFinite(opts.tempK) ? opts.tempK : 298.15;
  const pressureBar = opts.pressureBar !== undefined && Number.isFinite(opts.pressureBar) ? opts.pressureBar : 1.0;
  const rawWave = opts.wavelengthNm != null && Number.isFinite(opts.wavelengthNm) && opts.wavelengthNm > 0
    ? opts.wavelengthNm
    : opts.lightMode === 'uvc' ? 254
      : opts.lightMode === 'uvb' ? 302
      : opts.lightMode === 'uva' || opts.lightMode === 'uv' ? 365
      : opts.lightMode === 'vis' ? 450
      : null;

  const profiles = nodes.map(profileSpeciesLocal);
  const hasHydride = profiles.some((p) => p.isStrongHydride);
  const hasGrignard = profiles.some((p) => p.isGrignardReagent);
  const hasHalide = profiles.some((p) => p.waterSensitiveHalide);
  const hasPeroxideBond = nodes.some((n) => n.graph.bonds.some((b) => b.order === 1 && n.graph.atoms.some((a) => a.id === b.from && a.atomic_num === 8) && n.graph.atoms.some((a) => a.id === b.to && a.atomic_num === 8)));
  const hasStrongOxidant = hasPeroxideBond || profiles.some((p) => (p.oxidantE0V ?? 0) >= 0.9 && !p.isDioxygen);
  const hasDioxygen = profiles.some((p) => p.isDioxygen || p.formula === 'O2');
  const hasOzone = profiles.some((p) => p.formula === 'O3');
  const hasOrganoAlHydrideOnly =
    hasHydride &&
    nodes.some(
      (n, idx) =>
        profiles[idx].isStrongHydride &&
        n.graph.atoms.some((a) => a.atomic_num === 13) &&
        n.graph.atoms.some((a) => a.atomic_num === 6) &&
        !n.graph.atoms.some((a) => a.atomic_num === 3 || a.atomic_num === 11 || a.atomic_num === 19)
    );
  const hasHalogen = profiles.some((p) => p.formula === 'Br2' || p.formula === 'Cl2');
  const hasAlkane = profiles.some((p) => p.isFlammableHydrocarbon);
  const hasIonicSalt = profiles.some((p) => p.isIonicSalt);
  const hasAzide = profiles.some((p) => p.isAzide);
  const hasCyanideOrSulfide = profiles.some((p) => p.isCyanideOrSulfide);
  const hasStrongAcid = profiles.some((p) => p.isStrongAcid);
  const hasAqueousMineralOxidizer = nodes.some((n) => /食人鱼|piranha|王水|aqua\s*regia|硝化混酸/i.test(n.title)) || (hasStrongAcid && hasPeroxideBond);
  // 用统一的分子图路易斯酸/亲电指数识别强亲电体系：推荐溶剂必须避开亲核/可配位溶剂
  const hasStrongElectrophile = nodes.some((n, idx) => computeLewisElectrophileConflictScore(n, profiles[idx]).score >= 0.78);
  const hasOrganicSubstrate = profiles.some((p) => p.isOrganicSubstrate);
  const hasSn2Substrate = profiles.some((p) => p.hasSn2AlkylHalide);
  const hasSn2Nu = profiles.some((p) => p.isSn2Nucleophile);
  const hasHinderedBase = profiles.some((p) => p.isStericallyHinderedBase);
  const hasAromatic = profiles.some((p) => p.hasAromaticRing);
  const hasDiene = profiles.some((p) => p.hasConjugatedDiene);
  const hasDienophile = profiles.some((p) => p.hasEnoneDienophile);
  const hasOxidizingMineralAcid = profiles.some(
    (p) =>
      p.formula === 'HNO3' ||
      p.formula === 'H2O4S' ||
      p.formula === 'HClO4' ||
      p.formula === 'H2O2' ||
      /硝酸|浓硫酸|高氯酸|双氧水|过氧化氢/i.test(p.title)
  );
  const hasWaterNode = profiles.some((p) => p.formula === 'H2O' || p.formula === 'OH2');

  // --- Stage 1: 反应性排除（硬安全与副反应否决） ---
  const avoidSet = new Set<SandboxSolvent>();
  const safetyWarnings: string[] = [];

  if (hasAzide) {
    avoidSet.add('dcm');
    avoidSet.add('ccl4');
    safetyWarnings.push('叠氮化物严禁使用二氯甲烷/氯代烷烃（可能生成极易震爆的二叠氮甲烷 CH₂(N₃)₂）');
    if (hasStrongAcid) {
      safetyWarnings.push('叠氮盐遇强酸会逸出剧毒且易爆的叠氮酸气体 HN₃');
    }
  }
  if (hasCyanideOrSulfide && hasStrongAcid) {
    safetyWarnings.push('氰化物/硫化物遇酸会快速逸出剧毒气体 HCN / H₂S');
  }
  if (hasStrongOxidant || hasDioxygen || hasOzone) {
    avoidSet.add('anhydrous_thf');
    avoidSet.add('protic_alcohol');
    avoidSet.add('dmso');
    avoidSet.add('dmf');
    avoidSet.add('toluene');
    if (hasStrongOxidant && hasStrongAcid) { avoidSet.add('dcm'); avoidSet.add('ccl4'); }
    if (hasDioxygen || hasOzone) {
      safetyWarnings.push('含氧气/臭氧体系严禁使用甲苯、THF、醇类或 DMSO/DMF 等易燃/易过氧化有机溶剂');
    }
  }
  if (hasHydride || hasGrignard || hasHalide) {
    avoidSet.add('water');
    avoidSet.add('protic_alcohol');
    avoidSet.add('liquid_nh3');
  }
  if (hasHalogen && hasAromatic) {
    avoidSet.add('water');
    avoidSet.add('anhydrous_thf');
    avoidSet.add('protic_alcohol');
    avoidSet.add('dmso');
    avoidSet.add('dmf');
    avoidSet.add('liquid_nh3');
  }
  if (hasHinderedBase) {
    avoidSet.add('water');
    avoidSet.add('dcm');
    avoidSet.add('ccl4');
  }
  if (hasOrganicSubstrate && hasSn2Substrate && (hasAzide || hasSn2Nu || hasIonicSalt)) {
    avoidSet.add('water');
    avoidSet.add('ccl4');
    avoidSet.add('toluene');
  }

  // Stage 1b：用与实时溶剂预警条相同的 inspectSolventReagentConflicts 做全候选扫描，
  // 任何致命冲突溶剂（如 AsF5 遇 DMSO/DMF）都必须进入 avoidSet，绝不可能再被标成「★ 推荐」。
  const CONFLICT_SCAN_SOLVENTS: Array<Exclude<SandboxSolvent, 'neat'>> = [
    'water', 'ccl4', 'dcm', 'anhydrous_thf', 'toluene', 'acetonitrile', 'dmso', 'dmf', 'protic_alcohol', 'liquid_nh3',
  ];
  for (const candidateSolvent of CONFLICT_SCAN_SOLVENTS) {
    if (avoidSet.has(candidateSolvent)) continue;
    const conflict = inspectSolventReagentConflicts(nodes, candidateSolvent, tempK);
    if (conflict && conflict.severity === 'fatal') {
      avoidSet.add(candidateSolvent);
      if (!safetyWarnings.includes(conflict.shortReason)) safetyWarnings.push(conflict.shortReason);
    }
  }
  if (hasStrongElectrophile) {
    // 强亲电/路易斯酸（如 AsF5、酰卤）遇水/醇会水解；仅用于溶剂推荐排除，不改变反应路径判定
    avoidSet.add('water');
    avoidSet.add('protic_alcohol');
    if (!safetyWarnings.some((w) => /水解|质子性/.test(w))) {
      safetyWarnings.push('强亲电/路易斯酸体系遇水/醇相易发生水解或醇解，溶剂推荐已排除水与醇相');
    }
  }

  const makeRec = (
    solvent: SandboxSolvent,
    label: string,
    reason: string,
    extraAvoid: SandboxSolvent[] = [],
    preferredAlts: SandboxSolvent[] = []
  ): SolventRecommendation => {
    for (const s of extraAvoid) avoidSet.add(s);
    const alternatives = preferredAlts
      .filter((s) => s !== solvent && !avoidSet.has(s))
      .slice(0, 2)
      .map((s) => ({ solvent: s, label: SOLVENT_LABELS[s] }));
    return {
      solvent,
      label,
      reason: safetyWarnings.length > 0 ? `${reason}（安全注意：${safetyWarnings.join('；')}）` : reason,
      avoidSolvents: [...avoidSet],
      alternatives,
      safetyWarnings,
    };
  };

  // --- Stage 0: 无需溶剂（强氧化酸混液 / 固相热分解 / 干法固-固催化 / 气相 / 严禁同锅）识别 ---
  if (hasAqueousMineralOxidizer) {
    return makeRec('neat', '无溶剂（试剂自身酸/水相）', '强氧化性无机酸/过氧化物混液（如食人鱼洗液、王水、混酸）严禁加入二氯甲烷等任何有机溶剂，直接按自身酸/水相推演', ['dcm', 'ccl4', 'toluene', 'anhydrous_thf', 'protic_alcohol', 'dmso', 'dmf', 'acetonitrile', 'liquid_nh3'], ['water']);
  }
  if (hasStrongOxidant && hasHydride) {
    return makeRec(
      'neat',
      '无兼容溶剂（严禁同锅）',
      '强氧化剂与强氢负离子同锅存在剧烈氧化还原与燃爆风险，且严禁使用 THF/乙醚、DMSO/DMF 或醇类，须分步操作',
      ['anhydrous_thf', 'water', 'protic_alcohol', 'dmso', 'dmf']
    );
  }

  const PERMANENT_GAS_FORMULAS = new Set([
    'H2', 'N2', 'O2', 'CO', 'CO2', 'CH4', 'NH3', 'NO', 'N2O', 'NO2', 'SO2', 'H2S', 'C2H4', 'C2H2', 'C2H6', 'Ar', 'He',
  ]);
  const hasPermanentGas = profiles.some((p) => PERMANENT_GAS_FORMULAS.has(p.formula));
  const SOLID_CATALYST_OR_OXIDE_FORMULAS = new Set([
    'MnO2', 'O2Mn', 'Fe2O3', 'O3Fe2', 'Fe3O4', 'O4Fe3', 'CuO', 'OCu', 'V2O5', 'O5V2',
    'Al2O3', 'O3Al2', 'SiO2', 'O2Si', 'CaO', 'OCa', 'MgO', 'OMg', 'TiO2', 'O2Ti', 'ZnO', 'OZn',
    'Fe', 'Al', 'Cu', 'Zn', 'Ni', 'Pt', 'Pd', 'Ag', 'C',
  ]);
  const THERMAL_DECOMP_SOLID_SALTS = new Set([
    'ClKO3', 'KClO3', 'ClNaO3', 'NaClO3', 'ClKO4', 'KClO4', 'CaCO3', 'CCaO3',
    'NaHCO3', 'CHNaO3', 'KHCO3', 'CHKO3', 'Ag2O', 'OAg2',
    'HgO', 'OHg', 'NH4NO3', 'H4N2O3', 'NH4Cl', 'ClH4N', 'CuCO3', 'CCuO3', 'MgCO3', 'CMgO3',
  ]);
  const isSolidOxideOrMetal = (p: SpeciesReactivityProfileLocal): boolean =>
    SOLID_CATALYST_OR_OXIDE_FORMULAS.has(p.formula);
  const isThermalDecompSalt = (p: SpeciesReactivityProfileLocal): boolean =>
    THERMAL_DECOMP_SOLID_SALTS.has(p.formula);

  // 固相热分解 / 干法固-固催化（例如 KClO3 + MnO2、CaCO3 煅烧、NaHCO3 干烧、铝热 Al + Fe2O3 等）：
  // 全部组分为固态无机盐/难溶金属氧化物/单质金属且不含液态酸/水/有机底物 → 无需溶剂（neat）
  const hasThermalSalt = profiles.some(isThermalDecompSalt);
  const allDryInorganicSolids =
    !hasOrganicSubstrate &&
    !hasStrongAcid &&
    !hasOxidizingMineralAcid &&
    !hasWaterNode &&
    !hasPermanentGas &&
    profiles.every((p) => isThermalDecompSalt(p) || isSolidOxideOrMetal(p));
  const hasSolidOxideCatalystOnly =
    !hasOrganicSubstrate &&
    !hasStrongAcid &&
    !hasOxidizingMineralAcid &&
    !hasWaterNode &&
    profiles.some(isSolidOxideOrMetal) &&
    profiles.every((p) => isSolidOxideOrMetal(p) || isThermalDecompSalt(p));

  if (allDryInorganicSolids && (hasThermalSalt || hasSolidOxideCatalystOnly)) {
    return makeRec(
      'neat',
      '无溶剂（固相反应）',
      hasThermalSalt
        ? '固态无机盐热分解/固-固多相催化体系（如氯酸盐 + 金属氧化物、碳酸盐煅烧）直接在干态固相加热进行，无需液相溶剂（加水会阻止固相热裂解并限制温度至 373 K）'
        : '纯无机固-固反应体系（金属/难溶氧化物）在干态固相中直接反应，无需液相溶剂',
      ['water', 'anhydrous_thf', 'dcm', 'ccl4', 'protic_alcohol'],
      []
    );
  }

  const hasSolidMetalOrOxide = nodes.some((n) =>
    n.graph.atoms.some(
      (a) =>
        (a.atomic_num >= 21 && a.atomic_num <= 30) ||
        (a.atomic_num >= 39 && a.atomic_num <= 48) ||
        (a.atomic_num >= 72 && a.atomic_num <= 79) ||
        a.atomic_num === 13 ||
        a.atomic_num === 14
    )
  );
  const waterBpAtP = boilingPointAtPressureK(SOLVENT_PHYS_PROPS.water, pressureBar);
  const isHighTempAboveWaterBp = tempK >= waterBpAtP;
  // 多相态（气-液 / 气相）烃类与氧气反应（如三环庚烷 + O₂、烷烃/环烷烃/芳烃燃烧或本体氧化）：
  // 不含液相离子盐/酸碱/水相试剂时，直接按无溶剂（气相/本体多相）处理，严禁推荐甲苯等易燃有机溶剂
  if (
    hasDioxygen &&
    hasOrganicSubstrate &&
    !hasIonicSalt &&
    !hasStrongAcid &&
    !hasOxidizingMineralAcid &&
    !hasWaterNode &&
    (hasAlkane || hasAromatic || isHighTempAboveWaterBp)
  ) {
    return makeRec(
      'neat',
      '无溶剂（气-液/气相本体）',
      '烃类/有机底物与气态 O₂ 属于气-液或气相多相燃烧/本体氧化体系，无需额外液相溶剂，且严禁加入甲苯、THF、醇类等易燃溶剂',
      ['toluene', 'anhydrous_thf', 'protic_alcohol', 'dmso', 'dmf'],
      []
    );
  }
  if (
    (!hasOrganicSubstrate && (hasPermanentGas || isHighTempAboveWaterBp)) ||
    (hasPermanentGas && hasSolidMetalOrOxide && (isHighTempAboveWaterBp || !hasOrganicSubstrate)) ||
    (hasPermanentGas && hasAlkane && !hasIonicSalt && !hasStrongAcid && isHighTempAboveWaterBp)
  ) {
    return makeRec(
      'neat',
      '无溶剂（气相/高温固相）',
      hasPermanentGas
        ? '含气相反应物（如 N₂/H₂/O₂/CO/CH₄ 等）的气相或气-固多相催化体系无需液相溶剂，直接按无溶剂推演'
        : `当前温度（${Math.round(tempK)} K）已达到或高于该压力下常规水相沸点（${Math.round(waterBpAtP)} K），纯无机体系宜采用无溶剂固相/气相推演`,
      ['water', 'anhydrous_thf', 'dcm', 'ccl4', 'protic_alcohol'],
      []
    );
  }

  if (hasAromatic && hasStrongAcid && !hasIonicSalt && !hasHalogen) {
    return makeRec(
      'neat',
      '无溶剂（浓酸自身液相）',
      '浓强酸直接参与芳环亲电取代时宜在无额外稀释水相下进行（过量水会降低亲电体活度）',
      ['water', 'anhydrous_thf'],
      ['dcm']
    );
  }

  // --- Stage 2 & 3: 温度(T)/压力(P)/光照(λ) 物理可行性过滤 + 多反应物溶解度与机理综合打分 ---
  const ALL_LIQUID_SOLVENTS: Array<Exclude<SandboxSolvent, 'neat'>> = [
    'water',
    'protic_alcohol',
    'acetonitrile',
    'dmf',
    'dmso',
    'anhydrous_thf',
    'dcm',
    'toluene',
    'ccl4',
    'liquid_nh3',
  ];

  // 计算目标体系对溶剂的极性/溶解度需求权重
  const needsIonicSol = hasIonicSalt || hasOxidizingMineralAcid || (hasStrongAcid && !hasOrganicSubstrate);
  const needsOrganicSol = hasOrganicSubstrate || hasAromatic || hasDiene || hasDienophile || hasSn2Substrate;
  const needsNonpolarSol = hasAlkane || (hasHalogen && (hasAromatic || hasAlkane)) || hasOrganoAlHydrideOnly;
  const prefersPolarAprotic =
    (hasOrganicSubstrate && (hasSn2Substrate || hasAzide || hasSn2Nu || hasIonicSalt)) ||
    hasHinderedBase;

  interface ScoredSolvent {
    solvent: Exclude<SandboxSolvent, 'neat'>;
    score: number;
    bpAtP: number;
    liquidOk: boolean;
    uvOk: boolean;
    reasonTag: string;
  }

  const scored: ScoredSolvent[] = [];
  for (const s of ALL_LIQUID_SOLVENTS) {
    if (avoidSet.has(s)) continue;
    const prop = SOLVENT_PHYS_PROPS[s];
    const bpAtP = boilingPointAtPressureK(prop, pressureBar);
    const liquidOk = tempK >= prop.mpK && tempK <= bpAtP + 2;
    const uvOk = rawWave === null || rawWave >= prop.uvCutoffNm;

    // 物理条件不兼容直接大幅降权或淘汰
    if (!liquidOk) continue;
    if (!uvOk) continue;

    let score = 0;
    let reasonTag = '';

    // 1) 共溶度打分（满足全部反应物溶解）
    if (needsIonicSol && !needsOrganicSol) {
      score += prop.solvesIonic * 3.0;
      if (s === 'water') {
        score += 12;
        reasonTag = hasOxidizingMineralAcid
          ? '水相可稳定电离无机酸/盐并控温散热（已排除易被氧化的有机溶剂）'
          : '纯无机离子体系在水中电离溶解度最高且化学惰性';
      }
    } else if (needsIonicSol && needsOrganicSol) {
      // 双相共溶（有机底物 + 离子盐）：要求两者溶解度都高，且优先极性非质子释放亲核性
      score += Math.min(prop.solvesIonic, prop.solvesPolarOrg) * 3.2;
      if (prefersPolarAprotic && prop.polarAprotic) {
        score += 15;
        // DMF 常温液相温区宽（mp -61°C vs DMSO +18.5°C）且后处理更易旋蒸，SN2 优先推荐 DMF
        if (s === 'dmf') score += 5;
        reasonTag = '极性非质子溶剂可同时溶解有机底物与离子试剂，并避免氢键包裹削弱亲核活性';
      }
    } else if (needsNonpolarSol) {
      score += prop.solvesNonpolar * 3.0;
      if (hasHalogen && hasAromatic && s === 'dcm') {
        score += 12;
        reasonTag = '惰性氯代溶剂（DCM）对芳烃与卤素溶解度高、不与路易斯酸配位失活且便于控温';
      } else if (hasHalogen && hasAlkane && s === 'ccl4') {
        score += 12;
        reasonTag = '惰性无氢非极性溶剂对烃类与卤素共溶且不参与自由基夺氢副反应';
      } else if (hasOrganoAlHydrideOnly && s === 'toluene') {
        score += 14;
        reasonTag = '非配位惰性烃类对有机铝氢化物溶解佳且低温选择性好';
      }
    } else if (needsOrganicSol) {
      score += prop.solvesPolarOrg * 2.5 + prop.solvesNonpolar * 1.0;
    } else {
      score += prop.solvesPolarOrg + prop.solvesIonic;
    }

    // 2) 特定机理与试剂稳定性加权
    if ((hasHydride || hasGrignard) && !hasOrganoAlHydrideOnly && s === 'anhydrous_thf') {
      score += 22;
      reasonTag = '无水配位醚类（THF）可稳定溶剂化氢负离子/格氏试剂，已排除水与醇类';
    }
    if (hasHalide && !hasAzide && s === 'dcm') {
      score += 14;
      reasonTag = '无水惰性溶剂可溶解水敏酰卤/无机卤化物并防止水解';
    }
    if (hasHalide && hasAzide && s === 'acetonitrile') {
      score += 18;
      reasonTag = '无水乙腈兼顾溶解性与安全性，已排除水/醇及氯代溶剂';
    }
    if (hasStrongOxidant && needsOrganicSol && (s === 'dcm' || s === 'acetonitrile')) {
      score += 14;
      reasonTag = '耐氧化惰性介质，已排除易氧化/过氧化的醚、醇、DMSO/DMF 与甲苯';
    }
    if (hasHinderedBase && hasSn2Substrate && s === 'anhydrous_thf') {
      score += 16;
      reasonTag = '无水非质子醚类有助于高空间位阻碱驱动 E2 消除并防止水相失活';
    }
    if (hasDiene && hasDienophile && s === 'toluene') {
      score += 14;
      reasonTag = '甲苯高沸点且非极性惰性，适合 Diels–Alder 协同环加成加热推进';
    }
    // 强亲电/路易斯酸体系：亲核配位溶剂（乙腈/醚/液氨）即使未达致命阈值也显著降权，优先非配位 DCM/甲苯/CCl4 或 neat
    if (hasStrongElectrophile) {
      if (s === 'acetonitrile' || s === 'anhydrous_thf' || s === 'liquid_nh3') score -= 26;
      if (s === 'dcm' || s === 'toluene' || s === 'ccl4') score += 8;
    }
    // 液氨仅在低温（< 240 K）或高压下自然胜出，常温不强推
    if (s === 'liquid_nh3' && tempK > 245 && pressureBar < 8) {
      score -= 20;
    }

    scored.push({
      solvent: s,
      score,
      bpAtP,
      liquidOk,
      uvOk,
      reasonTag: reasonTag || `在 ${Math.round(tempK)} K / ${pressureBar} bar${rawWave ? ` / ${rawWave} nm` : ''} 条件下保持液相且透光，化学惰性且对反应物溶解度匹配`,
    });
  }

  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    const condDesc = `${Math.round(tempK)} K · ${pressureBar} bar${rawWave ? ` · ${rawWave} nm` : ''}`;
    return makeRec(
      'neat',
      '无溶剂（当前条件无兼容液相溶剂）',
      `在当前温压光条件（${condDesc}）下，排除反应性冲突与超出液相温区/UV 吸收截止的溶剂后无合适液相介质，建议采用无溶剂（neat）或调整温度/压力`,
      [],
      []
    );
  }

  const best = scored[0];
  const alts = scored.slice(1, 3).map((x) => x.solvent);
  const physNote = `当前 ${Math.round(tempK)} K / ${pressureBar} bar 下沸点约 ${Math.round(best.bpAtP)} K${rawWave ? `（${rawWave} nm 透光）` : ''}`;
  const bestLabel =
    best.solvent === 'water' && hasOxidizingMineralAcid
      ? '水 H₂O（或浓酸自身液相）'
      : SOLVENT_LABELS[best.solvent];

  return makeRec(
    best.solvent,
    bestLabel,
    `${best.reasonTag}（${physNote}）`,
    [],
    alts
  );
}

/** 3 轮 Weisfeiler-Lehman 拓扑对称等价类（自动合并对称等价原子，如乙酸酐 C#2/C#5） */
function computeAtomSymmetryClasses(g: ChemGraph): Map<number, string> {
  const adj = new Map<number, Array<{ to: number; order: number; arom: boolean }>>();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order, arom: Boolean(b.is_aromatic) });
    adj.get(b.to)?.push({ to: b.from, order: b.order, arom: Boolean(b.is_aromatic) });
  }
  let labels = new Map<number, string>();
  for (const a of g.atoms) {
    const deg = (adj.get(a.id) ?? []).length;
    labels.set(a.id, `${a.atomic_num}:${a.formal_charge}:${a.implicit_h}:${deg}:${a.is_aromatic ? 1 : 0}`);
  }
  for (let round = 0; round < 3; round++) {
    const next = new Map<number, string>();
    for (const a of g.atoms) {
      const nbSig = (adj.get(a.id) ?? [])
        .map((e) => `${e.arom ? 'a' : e.order}:${labels.get(e.to) ?? ''}`)
        .sort()
        .join(',');
      next.set(a.id, `${labels.get(a.id)}|[${nbSig}]`);
    }
    labels = next;
  }
  return labels;
}

function atomSymLabel(g: ChemGraph, atomId: number): string {
  const a = g.atoms.find((x) => x.id === atomId);
  if (!a) return `#${atomId}`;
  const sym = a.element || elementByNum(a.atomic_num).symbol;
  return `${sym}#${atomId}`;
}

/** Layer 1: 守恒型 Top-K 弯箭头建议器（对称等价原子合并 + 元素符号前缀） */
export function proposeCurvedArrowsLocal(nodes: CanvasNode[], topK = 3): CurvedArrowSuggestionLocal[] {
  const profiles = nodes.map(profileSpeciesLocal);
  const symMaps = nodes.map((n) => computeAtomSymmetryClasses(n.graph));

  interface MergedArrowBucket {
    fromTitle: string;
    toTitle: string;
    fromAtomIds: number[];
    toAtomIds: number[];
    fromGraph: ChemGraph;
    toGraph: ChemGraph;
    toDisplayLabels: string[];
    fromRationale: string;
    toRationale: string;
    arrowKind: CurvedArrowSuggestionLocal['arrowKind'];
    score: number;
    fmoTag: string;
  }
  const buckets = new Map<string, MergedArrowBucket>();

  for (let i = 0; i < profiles.length; i++) {
    for (let j = 0; j < profiles.length; j++) {
      if (i === j) continue;
      for (const d of profiles[i].donorSites.slice(0, 4)) {
        for (const a of profiles[j].acceptorSites.slice(0, 4)) {
          const fmoD = profiles[i].fmo;
          const fmoA = profiles[j].fmo;
          const homoC2 = fmoD?.homoCoeffsSq[d.atomId] ?? 0;
          const lumoC2 = fmoA?.lumoCoeffsSq[a.atomId] ?? 0;
          let fmoBonus = 0;
          let fmoTag = '';
          if (fmoD && fmoA && homoC2 > 0.05 && lumoC2 > 0.05) {
            const gap = Math.max(0.35, Math.abs(fmoD.homoEnergyBeta - fmoA.lumoEnergyBeta));
            fmoBonus = Math.min(0.18, (homoC2 * lumoC2) / gap * 0.45);
            fmoTag = ` [FMO: HOMO c²=${homoC2.toFixed(2)} → LUMO c²=${lumoC2.toFixed(2)}]`;
          }
          const isAromPiToAcyl =
            d.role === 'pi_donor' &&
            profiles[i].hasAromaticRing &&
            (profiles[j].isAnhydride || profiles[j].isAcylHalide || profiles[j].hasAldehydeOrKetone);
          const piPenalty = isAromPiToAcyl ? 0.22 : 0;
          const isAromPiToSulfuric =
            d.role === 'pi_donor' &&
            profiles[i].hasAromaticRing &&
            (profiles[j].formula === 'H2O4S' || profiles[j].formula === 'H2SO4');
          const searAdj = isAromPiToSulfuric
            ? a.atomicNum === 16 && a.role === 'polarized_electrophile'
              ? 0.26
              : a.role === 'acidic_proton'
                ? -0.30
                : 0
            : 0;
          const isProtonTransfer = a.role === 'acidic_proton' && (d.role === 'lone_pair_donor' || d.role === 'anionic_donor');
          const protonBonus = isProtonTransfer && (profiles[j].pkaAcid ?? 99) <= 5.0 ? 0.08 : 0;
          const score = Math.max(
            0.1,
            Math.min(0.99, Math.round((d.score * 0.50 + a.score * 0.45 + fmoBonus + protonBonus + searAdj - piPenalty) * 1000) / 1000)
          );
          const arrowKind: CurvedArrowSuggestionLocal['arrowKind'] = isProtonTransfer
            ? 'proton_transfer'
            : d.role === 'pi_donor'
              ? 'pi_attack'
              : 'lone_pair_attack';
          const dSym = symMaps[i].get(d.atomId) ?? String(d.atomId);
          const aSym = `${a.role}:${symMaps[j].get(a.atomId) ?? String(a.atomId)}`;
          const key = `${i}|${dSym}|${j}|${aSym}|${arrowKind}`;
          const existing = buckets.get(key);
          if (existing) {
            if (!existing.fromAtomIds.includes(d.atomId)) existing.fromAtomIds.push(d.atomId);
            if (!existing.toAtomIds.includes(a.atomId)) {
              existing.toAtomIds.push(a.atomId);
              if (a.displayLabel && !existing.toDisplayLabels.includes(a.displayLabel)) {
                existing.toDisplayLabels.push(a.displayLabel);
              }
            }
            if (score > existing.score) {
              existing.score = score;
              existing.fmoTag = fmoTag;
            }
          } else {
            buckets.set(key, {
              fromTitle: profiles[i].title,
              toTitle: profiles[j].title,
              fromAtomIds: [d.atomId],
              toAtomIds: [a.atomId],
              fromGraph: nodes[i].graph,
              toGraph: nodes[j].graph,
              toDisplayLabels: a.displayLabel ? [a.displayLabel] : [],
              fromRationale: d.rationale,
              toRationale: a.rationale,
              arrowKind,
              score,
              fmoTag,
            });
          }
        }
      }
    }
  }

  const out: CurvedArrowSuggestionLocal[] = [...buckets.values()].map((b) => {
    b.fromAtomIds.sort((x, y) => x - y);
    b.toAtomIds.sort((x, y) => x - y);
    const fromLabel = b.fromAtomIds.map((id) => atomSymLabel(b.fromGraph, id)).join('/');
    const toLabel = b.toDisplayLabels.length > 0
      ? b.toDisplayLabels.join('/')
      : b.toAtomIds.map((id) => atomSymLabel(b.toGraph, id)).join('/');
    return {
      fromTitle: b.fromTitle,
      fromAtomId: b.fromAtomIds[0],
      toTitle: b.toTitle,
      toAtomId: b.toAtomIds[0],
      arrowKind: b.arrowKind,
      score: b.score,
      atomConserved: true,
      rationale: `${b.fromTitle} ${fromLabel} (${b.fromRationale}) → ${b.toTitle} ${toLabel} (${b.toRationale})${b.fmoTag}`,
    };
  });
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, Math.max(1, topK));
}

/** Layer 0–2 混合体系物性漏斗总入口 */
export function evaluateMixtureReactivityLocal(
  nodes: CanvasNode[],
  solvent: SandboxSolvent,
  tempK = 298.15,
  catalyst = '',
  context?: ReactionContextInput
): MixtureReactivityLocalReport {
  const profiles = nodes.map(profileSpeciesLocal);
  const pathways: PropertyPathwayLocal[] = [];
  const warnings: string[] = [];
  const recommendedSolvent = recommendOptimalSolvent(nodes, {
    tempK,
    pressureBar: context?.pressureBar,
    wavelengthNm: context?.wavelengthNm,
    lightMode: context?.lightMode,
  });
  const equiv = context?.equiv ?? 1.0;
  const rawWaveNm =
    context?.wavelengthNm != null && Number.isFinite(context.wavelengthNm) && context.wavelengthNm > 0
      ? context.wavelengthNm
      : null;
  const rawLightMode = context?.lightMode ?? 'dark';
  const lightMode: 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc' =
    rawWaveNm !== null
      ? rawWaveNm < 280
        ? 'uvc'
        : rawWaveNm < 315
          ? 'uvb'
          : rawWaveNm < 400
            ? 'uva'
            : rawWaveNm <= 700
              ? 'vis'
              : 'ir'
      : rawLightMode === 'uv'
        ? 'uva'
        : rawLightMode;
  const isIlluminated = lightMode !== 'dark' && lightMode !== 'ir';

  // --- Stage 1: 负向拦截与可逆络合门（命中即直接终止并返回确定性结论，短路跳过 Stage 2/3） ---
  const hasCatalyst = Boolean((catalyst || '').trim());
  if (profiles.length >= 2 && !hasCatalyst && tempK <= 350 && !isIlluminated) {
    const hasReactiveAgent = profiles.some(
      (p) =>
        p.isStrongHydride ||
        p.isHydrideDonor ||
        p.isGrignardReagent ||
        p.isAcylHalide ||
        p.isAnhydride ||
        p.waterSensitiveHalide ||
        p.isStrongOxidant ||
        p.isPeroxyacid ||
        p.isAlkeneElectrophile ||
        (p.pkaAcid !== null && p.pkaAcid <= 2.5) ||
        (p.pkaConjAcid !== null && p.pkaConjAcid >= 13.5) ||
        p.isIonicSalt
    );

    // 1.1 纯标准溶剂物理混合（如 甲醇 + 1,4-二氧六环、THF + 己烷等）
    if (profiles.every((p) => p.isStandardSolvent) && !hasReactiveAgent) {
      return {
        confidenceTier: 'high',
        profiles,
        pathways: [],
        curvedArrowSuggestions: [],
        warnings: [],
        recommendedSolvent,
        stage1Verdict: {
          kind: 'inert_solvent_mix',
          title: '物理混合溶剂（298 K 下无化学反应）',
          summary: `所选组分（${profiles.map((p) => p.title).join(' + ')}）全部属于常规标准溶剂且不含活化试剂，在 ${Math.round(tempK)} K 下仅发生物理混溶，无自发共价反应。`,
        },
      };
    }

    // 1.2 惰性溶剂 + 亲电体（如 氯仿 + 氯化亚砜）：无强碱/质子试剂/亲核体活化
    const hasInertSolvent = profiles.some((p) => p.isInertSolvent);
    const hasProticOrNu = profiles.some(
      (p) =>
        p.containsProticOrWater ||
        p.isAcylNucleophile ||
        p.isSn2Nucleophile ||
        p.isCarbonylNucleophile ||
        p.isHydrideDonor ||
        p.isGrignardReagent ||
        p.isIonicSalt ||
        p.hasConjugatedDiene ||
        (p.pkaConjAcid !== null && p.pkaConjAcid >= 4.0)
    );
    const allInertOrElectrophile = profiles.every(
      (p) => p.isInertSolvent || p.waterSensitiveHalide || p.isAcylHalide || p.isAnhydride || p.isStrongOxidant || p.isAlkeneElectrophile
    );
    const hasVilsmeierPair =
      profiles.some((p) => p.formula === 'C3H7NO' || /二甲基甲酰胺|\bdmf\b/i.test(p.title)) &&
      profiles.some((p) => p.formula === 'C2F6O5S2' || p.formula === 'Cl3OP' || p.formula === 'Cl2OS' || p.formula === 'C2Cl2O2' || /三氟甲磺酸酐|三氯氧磷|氯化亚砜|草酰氯|tf2o|pocl3|socl2/i.test(p.title));
    if (hasInertSolvent && allInertOrElectrophile && !hasProticOrNu && !hasVilsmeierPair && solvent !== 'water' && solvent !== 'protic_alcohol') {
      return {
        confidenceTier: 'high',
        profiles,
        pathways: [],
        curvedArrowSuggestions: [],
        warnings: [],
        recommendedSolvent,
        stage1Verdict: {
          kind: 'inert_solvent_mix',
          title: '惰性溶剂 + 亲电试剂（无自发反应）',
          summary: `体系由惰性溶剂与亲电试剂组成（${profiles.map((p) => p.title).join(' + ')}），缺少质子给体、亲核试剂或强碱活化，在 ${Math.round(tempK)} K 下保持稳定不反应。`,
        },
      };
    }

    // 1.3 双亲电/双氧化体系极性互斥（E + E / Ox + Ox，如 DDQ + 氯化亚砜）
    const allElectrophileOrOxidant = profiles.every(
      (p) => p.waterSensitiveHalide || p.isAcylHalide || p.isAnhydride || p.isStrongOxidant || p.isAlkeneElectrophile
    );
    if (allElectrophileOrOxidant && !hasProticOrNu && solvent !== 'water' && solvent !== 'protic_alcohol') {
      return {
        confidenceTier: 'high',
        profiles,
        pathways: [],
        curvedArrowSuggestions: [],
        warnings: [],
        recommendedSolvent,
        stage1Verdict: {
          kind: 'polarity_mismatch',
          title: '双亲电/氧化体系极性互斥（E + E，无自发反应）',
          summary: `${profiles.map((p) => p.title).join(' + ')} 均为缺电子亲电试剂/氧化剂（已排除交叉共轭醌环伪反芳香干扰），电子极性互斥且缺少亲核给体或还原剂，在 ${Math.round(tempK)} K 下无自发反应。`,
        },
      };
    }

    // 1.4 高空间位阻非亲核碱 + 碳二亚胺（如 DIPEA + DCC）且无质子酸（pKa < 12）活化
    const hasHinderedBase = profiles.some((p) => p.isStericallyHinderedBase);
    const hasCarbodiimide = profiles.some((p) => p.isCarbodiimide);
    const hasAcidActivator = profiles.some((p) => p.pkaAcid !== null && p.pkaAcid < 12);
    if (hasHinderedBase && hasCarbodiimide && !hasAcidActivator && solvent !== 'water') {
      return {
        confidenceTier: 'high',
        profiles,
        pathways: [],
        curvedArrowSuggestions: [],
        warnings: [],
        recommendedSolvent,
        stage1Verdict: {
          kind: 'sterically_blocked',
          title: '空间位阻屏蔽且缺少质子活化（无自发反应）',
          summary: `检测到高空间位阻非亲核碱（${profiles.filter((p) => p.isStericallyHinderedBase).map((p) => p.title).join('、')}）与需质子酸活化的碳二亚胺（${profiles.filter((p) => p.isCarbodiimide).map((p) => p.title).join('、')}），在缺少质子酸（pKa < 12）时无法形成 O-酰基异脲活性中间体，常温下不发生反应。`,
        },
      };
    }

    // 1.5 纯路易斯酸 + 路易斯碱可逆配位缔合（如 DIPEA + DIBAL-H）：
    // 严格要求供体与受体为不同物种（base.id !== acid.id），且体系不含活泼质子、可还原不饱和键、自由基或强氧化还原对
    const distinctLewisBases = profiles.filter((p) => p.isLewisBase && !p.isLewisAcid && !p.isStrongHydride && !p.isRadical && !p.isStrongOxidant);
    const distinctLewisAcids = profiles.filter((p) => p.isLewisAcid && !p.isRadical && !p.isStrongOxidant);
    const hasDistinctLewisPair = distinctLewisBases.some((b) => distinctLewisAcids.some((a) => a.id !== b.id));
    const hasReducibleOrProticOrRedox = profiles.some(
      (p) =>
        p.containsProticOrWater ||
        p.hasAldehydeOrKetone ||
        p.hasNonAromaticAlkene ||
        p.isAcylHalide ||
        p.isAnhydride ||
        p.isStrongOxidant ||
        p.isRadical ||
        p.isPeroxyacid ||
        p.hasSn2AlkylHalide ||
        p.isCarbodiimide
    ) || profiles.some((ox) =>
      ox.oxidantE0V !== null &&
      profiles.some((red) => red.id !== ox.id && red.reductantE0V !== null && ox.oxidantE0V! - red.reductantE0V >= 0.4)
    );
    if (hasDistinctLewisPair && !hasReducibleOrProticOrRedox && solvent !== 'water' && solvent !== 'protic_alcohol') {
      return {
        confidenceTier: 'high',
        profiles,
        pathways: [],
        curvedArrowSuggestions: [],
        warnings: [],
        recommendedSolvent,
        stage1Verdict: {
          kind: 'reversible_lewis_adduct',
          title: '可逆路易斯酸碱配位缔合（无不可逆共价反应）',
          summary: `${distinctLewisBases.map((p) => p.title).join('、')} 的孤对电子与 ${distinctLewisAcids.map((p) => p.title).join('、')} 的空轨道仅发生可逆路易斯酸碱配位缔合，因体系不含活泼质子、强氧化还原对、自由基或可还原不饱和键，在 ${Math.round(tempK)} K 下无不可逆共价成键反应。`,
        },
      };
    }
  }

  const solventIsProtic = solvent === 'water' || solvent === 'protic_alcohol';
  const solventIsEther = solvent === 'anhydrous_thf';
  const protics = profiles.filter((p) => p.containsProticOrWater);

  // 1) Water-sensitive inorganic halide hydrolysis & acyl halide hydrolysis with H2O
  const inorganicHalides = profiles.filter((p) => p.waterSensitiveHalide && !p.isAcylHalide);
  const acylHalides = profiles.filter((p) => p.isAcylHalide);
  const hasWaterReactant = profiles.some((p) => p.isWater);
  const hasCarboxylOnlyProtic =
    !hasWaterReactant &&
    !solventIsProtic &&
    protics.length > 0 &&
    protics.every(
      (p) =>
        !p.isWater &&
        !p.anions.includes('OH-') &&
        p.pkaAcid !== null &&
        p.pkaAcid <= 6.0 &&
        /C\d*H\d*O[2-9]/.test(p.formula)
    );
  if (inorganicHalides.length > 0 && ((protics.length > 0 && !hasCarboxylOnlyProtic) || solventIsProtic)) {
    const hasStrongBase = profiles.some((p) => p.anions.includes('OH-') || (p.pkaConjAcid ?? 0) >= 14);
    const hasIonicBase = profiles.some((p) => p.isIonicSalt && (p.anions.includes('OH-') || (p.pkaConjAcid ?? 0) >= 14));
    const isNonpolarAprotic = solvent === 'dcm' || solvent === 'toluene' || solvent === 'ccl4';
    const isHeterogeneous = hasIonicBase && isNonpolarAprotic;
    const isPocl3Only = inorganicHalides.every((p) => p.formula === 'Cl3OP' || p.formula === 'POCl3');
    const dg = -210;
    let kin = estimateKineticBarrierBep('hydrolysis_halide', dg, tempK);
    if (isHeterogeneous) {
      kin = {
        ...kin,
        deltaGDaggerKjMol: 78.0,
        halfLifeLabel: '非均相传质受限（固-液界面缓慢反应）',
        kineticVerdict: 'room_temp_feasible',
      };
    } else if (isPocl3Only) {
      kin = {
        ...kin,
        deltaGDaggerKjMol: 52.0,
        halfLifeLabel: '分钟级（初期分层较慢，放热后自催化加速）',
        kineticVerdict: 'room_temp_feasible',
      };
    }
    const hydDesc = isHeterogeneous
      ? `离子型强碱在非极性非质子溶剂（${solvent.toUpperCase()}）中几乎不溶，与水敏卤化物仅在固-液界面发生较慢的非均相碱性水解（传质受限，非瞬时均相反应）；产物为含氧酸盐与金属卤化物（如 Li₃PO₄ + LiCl + H₂O），足量强碱中和下不逸出 HCl 酸雾。`
      : hasStrongBase
        ? `水敏无机卤化物遇强碱/氢氧化物发生碱性水解（ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}），放热生成含氧酸盐与金属卤化物（如 LiCl/NaCl），足量碱中和下不逸出 HCl 酸雾。`
        : `水敏无机卤化物遇含水/质子体系发生水解（ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}），放热并析出 HCl/HBr 酸雾。`;
    const baseNode = hasStrongBase
      ? nodes.find((_n, idx) => profiles[idx].anions.includes('OH-') || (profiles[idx].pkaConjAcid ?? 0) >= 14)
      : undefined;
    const alkaliAtom = baseNode?.graph.atoms.find((a) => [3, 11, 19].includes(a.atomic_num));
    const baseAlkaliSym = alkaliAtom ? (alkaliAtom.atomic_num === 3 ? 'Li' : alkaliAtom.atomic_num === 11 ? 'Na' : 'K') : null;
    const hydBuilt = buildInorganicHalideHydrolysisProducts(inorganicHalides[0].formula, baseAlkaliSym);
    const waterSolvGraph = protics.length === 0 && solventIsProtic ? buildStandardSmallGraph('H2O', 'hal-hyd-h2o') : null;
    const halPartIds = hydBuilt
      ? [inorganicHalides[0].id, ...(baseNode ? [baseNode.id] : protics[0] ? [protics[0].id] : [])]
      : undefined;
    pathways.push({
      title: isHeterogeneous
        ? `水敏卤化物非均相碱性水解（${inorganicHalides.map((p) => p.formula).join(' / ')}）`
        : `水敏卤化物${isPocl3Only ? '' : '剧烈'}${hasStrongBase ? '碱性水解' : '水解/醇解'}（${inorganicHalides.map((p) => p.formula).join(' / ')}）`,
      reactionClass: 'hydrolysis_halide',
      severity: isHeterogeneous ? 'warning' : 'danger',
      confidenceTier: 'high',
      summary: hydDesc,
      deltaGKjMol: dg,
      kinetics: kin,
      ...(hydBuilt ? { products: hydBuilt.products, ...(hydBuilt.reactantCoeffs ? { reactantCoeffs: hydBuilt.reactantCoeffs } : {}) } : {}),
      ...(halPartIds ? { participatingNodeIds: halPartIds } : {}),
      ...(waterSolvGraph ? { implicitSolventGraphs: [waterSolvGraph] } : {}),
    });
  } else if (acylHalides.length > 0 && (hasWaterReactant || solvent === 'water')) {
    const dg = -115;
    const kin = estimateKineticBarrierBep('hydrolysis_halide', dg, tempK);
    const acylNode = nodes.find((n) => n.id === acylHalides[0].id);
    const waterNode = nodes.find((_n, idx) => profiles[idx].isWater);
    const waterGraph = waterNode?.graph ?? buildStandardSmallGraph('H2O', 'acyl-hyd-h2o');
    const acylHydProds = acylNode && waterGraph
      ? buildAcylSubstitutionProducts(acylNode.graph, waterGraph, acylHalides[0].title, waterNode?.title ?? '水')
      : null;
    pathways.push({
      title: `酰卤水解（${acylHalides.map((p) => p.title).join(' / ')} + H₂O）`,
      reactionClass: 'hydrolysis_halide',
      severity: 'warning',
      confidenceTier: 'high',
      summary: `酰卤遇水迅速发生水解生成羧酸与 HX（ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
      deltaGKjMol: dg,
      kinetics: kin,
      ...(acylHydProds ? { products: acylHydProds } : {}),
      ...(acylNode ? { participatingNodeIds: waterNode ? [acylNode.id, waterNode.id] : [acylNode.id] } : {}),
      ...(!waterNode && waterGraph ? { implicitSolventGraphs: [waterGraph] } : {}),
    });
  }

  // 2) Strong hydride protic quench (LiAlH4 / NaH + H2O / ROH / RCO3H)
  const isPeroxyacidGraph = (g: ChemGraph): boolean => {
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, Array<{ to: number; order: number }>>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push({ to: b.to, order: b.order });
      adj.get(b.to)?.push({ to: b.from, order: b.order });
    }
    for (const o1 of g.atoms) {
      if (o1.atomic_num !== 8 || o1.formal_charge !== 0) continue;
      const n1 = (adj.get(o1.id) ?? []).filter((e) => amap.get(e.to)?.atomic_num !== 1);
      const hasH = (o1.implicit_h || 0) > 0 || (adj.get(o1.id) ?? []).some((e) => amap.get(e.to)?.atomic_num === 1);
      if (!hasH || n1.length !== 1 || n1[0].order !== 1) continue;
      const o2 = amap.get(n1[0].to);
      if (!o2 || o2.atomic_num !== 8) continue;
      const n2 = (adj.get(o2.id) ?? []).filter((e) => e.to !== o1.id && amap.get(e.to)?.atomic_num !== 1);
      for (const e2 of n2) {
        const cAtom = amap.get(e2.to);
        if (cAtom && cAtom.atomic_num === 6) {
          const hasCblO = (adj.get(cAtom.id) ?? []).some(
            (e3) => e3.order === 2 && amap.get(e3.to)?.atomic_num === 8
          );
          if (hasCblO) return true;
        }
      }
    }
    return false;
  };
  const strongHydrides = profiles.filter((p) => p.isStrongHydride);
  if (strongHydrides.length > 0 && (protics.length > 0 || solventIsProtic)) {
    const hydNode = nodes.find((n) => n.id === strongHydrides[0].id);
    const protNode = protics.length > 0 ? nodes.find((n) => n.id === protics[0].id) : undefined;
    const protGraph =
      protNode?.graph ??
      (solvent === 'protic_alcohol'
        ? buildStandardSmallGraph('EtOH', 'quench-etoh')
        : buildStandardSmallGraph('H2O', 'quench-h2o'));
    const protLabel = protNode?.title ?? (solvent === 'protic_alcohol' ? '乙醇' : '水');
    const quenchProds = hydNode && protGraph
      ? buildHydrideQuenchProducts(hydNode.graph, protGraph, protLabel)
      : null;
    const isPeroxy = protGraph ? isPeroxyacidGraph(protGraph) : false;
    const hydProfile = strongHydrides[0];
    const protProfile = protics[0];
    const protPka = protProfile?.pkaAcid ?? (solvent === 'water' ? 15.7 : 15.5);
    const isMildNeutralHydride = !hydProfile.isIonicSalt;
    const dg = isPeroxy
      ? -185
      : protPka <= 0
        ? -205
        : protPka <= 2.5
          ? -185
          : protPka <= 7.0
            ? -165
            : protPka <= 12.0
              ? -145
              : -150;
    const quenchBarrier = protPka <= 0
      ? 8
      : protPka <= 2.5
        ? 12
        : protPka <= 7.0
          ? (isMildNeutralHydride ? 62 : 18)
          : protPka <= 12.0
            ? (isMildNeutralHydride ? 78 : 28)
            : (isMildNeutralHydride ? 68 : 10);
    const kin = isPeroxy
      ? estimateKineticBarrierBep('hydride_quench', dg, tempK)
      : buildKineticFromBarrier('hydride_quench', dg, quenchBarrier, tempK);
    pathways.push({
      title: `强氢负离子剧烈淬灭析氢（${strongHydrides.map((p) => p.title).join(' / ')}）`,
      reactionClass: 'hydride_quench',
      severity: !isPeroxy && kin.deltaGDaggerKjMol >= 55 ? 'warning' : 'danger',
      confidenceTier: 'high',
      summary: isPeroxy
        ? `串联剧烈反应警告（存在放热失控/爆炸风险）：① 瞬时质子淬灭：过氧酸（pKa ≈ 7.6）的 O–O–H 质子立即被强氢负离子夺取并剧烈析出 H₂↑，按 4:1 计量比生成过氧羧酸锂/铝盐（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）；② O–O 过氧键后续还原断裂：过氧酸根保留极弱 O–O 键（约 140–170 kJ/mol），若还原剂足量/过量，剩余 Al–H 将继续切断 O–O 键生成羧酸盐并深度还原羰基为对应苯甲醇。`
        : kin.deltaGDaggerKjMol >= 45
          ? `弱/中等质子源（pKa ≈ ${protPka.toFixed(1)}）与有机金属氢化物发生放热质子淬灭并持续析出 H₂ 气体，反应处于秒至分钟量级（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`
          : `强氢负离子遇${protPka <= 2.5 ? '强酸' : '水/质子溶剂'}立即发生剧烈质子淬灭并大量析出 H₂ 气体（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
      deltaGKjMol: dg,
      kinetics: kin,
      ...(quenchProds ? { products: quenchProds } : {}),
      ...(hydNode ? { participatingNodeIds: protNode ? [hydNode.id, protNode.id] : [hydNode.id] } : {}),
      ...(!protNode && protGraph ? { implicitSolventGraphs: [protGraph] } : {}),
    });
  }

  // 3) Kinetically blocked uncatalyzed gas/hydrocarbon reactions at 298 K
  const hasH2 = profiles.some((p) => p.isDihydrogen);
  const hasN2 = profiles.some((p) => p.isDinitrogen);
  const hasAlkene = profiles.some((p) => p.hasNonAromaticAlkene);
  if (hasN2 && hasH2) {
    const dg = -33;
    const kin = estimateKineticBarrierBep('kinetically_blocked_gas', dg, tempK);
    pathways.push({
      title: '热力学有利但常温动力学阻滞（N₂ + H₂ 合成氨）',
      reactionClass: 'kinetically_blocked_gas',
      severity: 'info',
      confidenceTier: 'high',
      summary: `N≡N 三键键能高达 945 kJ/mol，常温无铁催化剂时活化能垒极高（ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}），不会自发反应。`,
      deltaGKjMol: dg,
      kinetics: kin,
    });
  }
  if (hasAlkene && hasH2) {
    const dg = -101;
    const kin = estimateKineticBarrierBep('kinetically_blocked_gas', dg, tempK);
    pathways.push({
      title: '热力学有利但常温动力学阻滞（烯烃 + H₂ 无催化氢化）',
      reactionClass: 'kinetically_blocked_gas',
      severity: 'info',
      confidenceTier: 'high',
      summary: `烯烃与 H₂ 协同加成受轨道对称性禁阻，无 Pd/Pt/Ni 等过渡金属催化剂时能垒极高（ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}），常温不自发反应。`,
      deltaGKjMol: dg,
      kinetics: kin,
    });
  }

  // 4) Redox (ΔE° > 0.15 V)
  for (const ox of profiles) {
    if (ox.oxidantE0V === null) continue;
    for (const red of profiles) {
      if (ox.id === red.id || red.reductantE0V === null) continue;
      // Hydrocarbons (alkanes/arenes/alkenes) are kinetically inert to fast inorganic redox at 298 K
      // without UV/spark/Lewis acid; they only enter the O2 combustion kinetically-blocked branch below.
      if (red.isFlammableHydrocarbon && !ox.isDioxygen) continue;
      const dE = ox.oxidantE0V - red.reductantE0V;
      if (dE <= 0.15) continue;
      if (ox.isDioxygen && (red.isFlammableHydrocarbon || red.isDihydrogen) && tempK < 750) {
        const dg = red.isDihydrogen ? -237 : -818;
        const kin = estimateKineticBarrierBep('combustion_alkane', dg, tempK);
        pathways.push({
          title: `热力学有利但常温动力学阻滞（${red.title} + ${ox.title}）`,
          reactionClass: 'combustion_alkane',
          severity: 'info',
          confidenceTier: 'high',
          summary: `虽然氧化燃烧热力学极有利（ΔG ≈ ${dg} kJ/mol），但常温无火花/催化剂时活化能垒极高（ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}），不会自发反应。`,
          deltaGKjMol: dg,
          kinetics: kin,
        });
      } else if (red.isDihydrogen) {
        // 通用 H₂ 动力学门控：H–H 键能 436 kJ/mol，无贵金属加氢催化剂（Pt/Pd/Ni/Rh/Ru）、非高温（< 523 K）、非光解卤化时动力学受阻
        const dg = Math.round(-2 * 96.485 * dE * 10) / 10;
        const hasHydroCat = /pt|pd|ni|rh|ru|ir|raney|铂|钯|镍|铑|钌|兰尼/i.test(catalyst ?? '');
        const oxNodeForH2 = nodes.find((n) => n.id === ox.id);
        const isCl2Uv =
          isIlluminated &&
          Boolean(oxNodeForH2 && computeSummary(oxNodeForH2.graph).formula === 'Cl2');
        if (!hasHydroCat && tempK < 523 && !isCl2Uv) {
          const kinBlocked = estimateKineticBarrierBep('kinetically_blocked_gas', dg, tempK);
          pathways.push({
            title: `热力学有利但动力学受阻（${red.title} + ${ox.title}，无催化活化）`,
            reactionClass: 'kinetically_blocked_gas',
            severity: 'info',
            confidenceTier: 'high',
            summary: `标准电势差 ΔE° ≈ +${dE.toFixed(2)} V（ΔG ≈ ${dg} kJ/mol），但 H₂ 的 H–H 共价键能高达 436 kJ/mol，在 ${Math.round(tempK)} K、无 Pt/Pd/Ni 等加氢催化剂（或高温）时活化能垒极高（ΔG‡ ≈ ${kinBlocked.deltaGDaggerKjMol} kJ/mol，${kinBlocked.halfLifeLabel}），动力学受阻、不会自发反应。`,
            deltaGKjMol: dg,
            kinetics: kinBlocked,
          });
          continue;
        }
        const kin = estimateKineticBarrierBep('inorganic_redox_fast', dg, tempK);
        pathways.push({
          title: `催化/高温还原氧化还原（${ox.title} 氧化 ${red.title}，ΔE° ≈ +${dE.toFixed(2)} V）`,
          reactionClass: 'inorganic_redox_fast',
          severity: 'warning',
          confidenceTier: 'high',
          summary: `在催化或高温活化下，标准电势差 ΔE° = +${dE.toFixed(2)} V（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）驱动 H₂ 还原反应发生。`,
          deltaGKjMol: dg,
          kinetics: kin,
        });
      } else {
        const dg = Math.round(-2 * 96.485 * dE * 10) / 10;
        const oxNode = nodes.find((n) => n.id === ox.id);
        const redNode = nodes.find((n) => n.id === red.id);
        const isAproticSolvent = solvent !== 'water' && solvent !== 'protic_alcohol';
        const hasProticAcidReactant = nodes.some((n) =>
          ['HCl', 'ClH', 'HBr', 'BrH', 'HI', 'IH', 'H2SO4', 'H2O4S', 'HNO3', 'HO3N'].includes(
            computeSummary(n.graph).formula
          )
        );
        const isHalogenWithBareMetal =
          Boolean(oxNode && ['Cl2', 'Br2'].includes(computeSummary(oxNode.graph).formula)) &&
          Boolean(redNode && redNode.graph.atoms.length === 1 && redNode.graph.atoms[0].formal_charge === 0);
        // 通用水相介质门控：无水/无溶剂且非强氢负离子、非液态质子酸、非气相卤素+单质金属、常温（< 473 K）下，
        // 固态盐与常规还原剂缺乏离子解离与水合驱动力，判为无水相介质动力学受阻。
        if (
          isAproticSolvent &&
          !red.isStrongHydride &&
          !hasProticAcidReactant &&
          !isHalogenWithBareMetal &&
          tempK < 473
        ) {
          const kinDry = estimateKineticBarrierBep('kinetically_blocked_gas', dg, tempK);
          pathways.push({
            title: `无水相介质动力学受阻（${ox.title} + ${red.title}）`,
            reactionClass: 'kinetically_blocked_gas',
            severity: 'info',
            confidenceTier: 'high',
            summary: `水相标态电势差 ΔE° ≈ +${dE.toFixed(2)} V（ΔG ≈ ${dg} kJ/mol），但当前为无水/无溶剂体系（${solvent}，${Math.round(tempK)} K），缺少离子化介质与水合驱动力，固-固/固-气电子转移动力学受阻（ΔG‡ ≈ ${kinDry.deltaGDaggerKjMol} kJ/mol，${kinDry.halfLifeLabel}）。`,
            deltaGKjMol: dg,
            kinetics: kinDry,
          });
          continue;
        }
        const kin = estimateKineticBarrierBep('inorganic_redox_fast', dg, tempK);
        const hasH2SO4 = nodes.some((n) => computeSummary(n.graph).formula === 'H2O4S');
        const redoxProds =
          oxNode && redNode
            ? buildInorganicRedoxProducts(oxNode.graph, redNode.graph, {
                solvent,
                hasStrongAcid: hasH2SO4,
                acidFormula: hasH2SO4 ? 'H2O4S' : undefined,
              })
            : null;
        const oxLabelSuffix = (() => {
          if (!oxNode) return '';
          const highOxAtom = oxNode.graph.atoms.find((a) => [24, 25, 26, 29, 76].includes(a.atomic_num));
          if (!highOxAtom) return '';
          const symMap: Record<number, string> = { 24: 'Cr', 25: 'Mn', 26: 'Fe', 29: 'Cu', 76: 'Os' };
          const oBondSum = oxNode.graph.bonds
            .filter((b) => b.from === highOxAtom.id || b.to === highOxAtom.id)
            .reduce((s, b) => s + (b.order || 1), 0);
          const os = oBondSum + (highOxAtom.formal_charge || 0);
          const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][Math.max(0, Math.min(8, os))] || String(os);
          return `${symMap[highOxAtom.atomic_num]}(${roman}) `;
        })();
        const anhydrousSummaryExtra =
          red.isStrongHydride && isAproticSolvent
            ? `无水/无溶剂条件下 ${oxLabelSuffix}强氧化剂与强氢负离子还原剂将发生剧烈、不可逆的放热氧化还原，伴随高能键重组与气体逸出/喷溅失控风险。`
            : '';
        pathways.push({
          title: `自发氧化还原（${ox.title} 氧化 ${red.title}，ΔE° ≈ +${dE.toFixed(2)} V）`,
          reactionClass: 'inorganic_redox_fast',
          severity: 'danger',
          confidenceTier: 'high',
          summary: `标准电势差 ΔE° = +${dE.toFixed(2)} V（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}），氧化还原将优先发生。${anhydrousSummaryExtra}`,
          deltaGKjMol: dg,
          kinetics: kin,
          ...(redoxProds ? { products: redoxProds } : {}),
        });
      }
    }
  }

  // 4b) Hassner polarizable halogen + pseudohalide / azide (e.g. Br2 + NaN3 -> BrN3 + NaBr↓)
  for (const hal of profiles) {
    if (!hal.isPolarizableHalogenElectrophile) continue;
    for (const nu of profiles) {
      if (hal.id === nu.id || !nu.isPseudohalideNucleophile) continue;
      if (nu.isAzide) {
        const halNode = nodes.find((n) => n.id === hal.id);
        const nuNode = nodes.find((n) => n.id === nu.id);
        const hassnerProds = halNode && nuNode
          ? buildHalogenAzideProducts(halNode.graph, nuNode.graph, hal.title, nu.title)
          : null;
        const dgKinetic = -95;
        const kinFast = buildKineticFromBarrier('halogen_pseudohalide_substitution', dgKinetic, 42, tempK);
        const halZ = (halNode?.graph.atoms.reduce((m, a) => Math.max(m, a.atomic_num), 0) || 35);
        const xn3Formula = halZ === 17 ? 'ClN₃' : halZ === 53 ? 'IN₃' : 'BrN₃';
        const xn3Name = halZ === 17 ? '氯化叠氮' : halZ === 53 ? '碘化叠氮' : '溴化叠氮';
        const x2Formula = halZ === 17 ? 'Cl₂' : halZ === 53 ? 'I₂' : 'Br₂';
        const mxFormula = nu.cations.includes('K+')
          ? (halZ === 17 ? 'KCl' : halZ === 53 ? 'KI' : 'KBr')
          : (halZ === 17 ? 'NaCl' : halZ === 53 ? 'NaI' : 'NaBr');
        const dgDecomp = halZ === 17 ? -955.5 : halZ === 53 ? -760 : -885;
        warnings.push(
          `⚠ 极高危爆炸警告：${hal.title} 与 ${nu.title} 反应原位生成${xn3Name}（${xn3Formula}），纯品或高浓度下对震动、摩擦和升温极度敏感，易发生剧烈爆炸分解（2 ${xn3Formula} → ${x2Formula} + 3 N₂↑）；严禁浓缩或分离纯品，仅限低温稀释溶液原位使用！`
        );
        pathways.push({
          title: `亲核卤代原位制备${xn3Name}（${hal.title} + ${nu.title} → ${xn3Formula} + ${mxFormula}，Hassner 反应）`,
          reactionClass: 'halogen_pseudohalide_substitution',
          severity: 'danger',
          confidenceTier: 'high',
          summary: `叠氮负离子（N₃⁻）作为强拟卤素亲核试剂迅速进攻高度可极化的 ${x2Formula} 低能 σ* 反键轨道，生成高张力、极易爆的${xn3Name}（${xn3Formula}）并析出难溶于乙腈等有机溶剂的 ${mxFormula} 沉淀持续推动平衡右移（ΔG ≈ ${dgKinetic} kJ/mol，ΔG‡ ≈ ${kinFast.deltaGDaggerKjMol} kJ/mol，${kinFast.halfLifeLabel}）。⚠ 安全注意：${xn3Formula} 极不稳定，仅限低温稀释原位捕获（如烯烃卤叠氮化），严禁分离浓缩！`,
          deltaGKjMol: dgKinetic,
          kinetics: kinFast,
          ...(hassnerProds ? { products: hassnerProds } : {}),
        });
        const kinDecomp = buildKineticFromBarrier('inorganic_redox_fast', dgDecomp, 62, tempK);
        pathways.push({
          title: `热力学爆炸分解终点（${x2Formula} + 2 ${nu.title} → 2 ${mxFormula} + 3 N₂）`,
          reactionClass: 'inorganic_redox_fast',
          severity: 'danger',
          confidenceTier: 'competing',
          summary: `若体系中无烯烃等捕获底物，或温度升高 / 浓度增大，原位生成的 ${xn3Formula} 将自发发生剧烈歧化爆炸分解（2 ${xn3Formula} → ${x2Formula} + 3 N₂↑），总化学计量对应 ${x2Formula} + 2 NaN₃ → 2 ${mxFormula} + 3 N₂↑（标准自由能变 ΔrG° ≈ ${dgDecomp} kJ/mol，${kinDecomp.halfLifeLabel} 剧烈放热逸出大量氮气）。`,
          deltaGKjMol: dgDecomp,
          kinetics: kinDecomp,
        });
      }
    }
  }

  // 5) Inorganic ionic precipitation (double displacement, distinct reactants)
  if (solvent === 'water' || solvent === 'neat') {
    const seenPptPairs = new Set<string>();
    const isSupercriticalWater = solvent === 'water' && tempK >= 647.1;
    const isAboveWaterBp = solvent === 'water' && tempK > 373.15;
    for (let i = 0; i < profiles.length; i++) {
      for (let j = 0; j < profiles.length; j++) {
        if (i === j) continue;
        for (const cat of profiles[i].cations) {
          const table = INSOLUBLE_ION_PAIRS[cat];
          if (!table) continue;
          for (const an of profiles[j].anions) {
            const ppt = table[an];
            if (!ppt) continue;
            const pairKey = `${i}|${j}|${cat}|${an}`;
            if (seenPptPairs.has(pairKey)) continue;
            seenPptPairs.add(pairKey);
            const dg = -48;
            const kin = estimateKineticBarrierBep('ionic_precipitation', dg, tempK);
            // 构造完整难溶盐（含多原子阴离子 SO4^2-/CO3^2-/OH-/PO4^3-）+ 旁观盐副产物
            const pptProducts = buildIonicPrecipitationProducts(nodes[i].graph, nodes[j].graph, cat, an, ppt) ?? undefined;
            const highTempNotes: string[] = [];
            if (isSupercriticalWater) {
              highTempNotes.push(
                `设定温度 ${Math.round(tempK)} K 已超过水的临界温度（647.1 K）：常压下已无液态水（呈过热蒸汽，转为熔盐–固相界面复分解），高压密闭下为低介电常数超临界水，常温水溶液 pKsp 沉淀公式已失效`
              );
            } else if (isAboveWaterBp) {
              highTempNotes.push(
                `设定温度 ${Math.round(tempK)} K 已高于常压水沸点（373.15 K）：常压下水将汽化干烧，需封管/高压釜维持液相或按高温熔盐界面处理`
              );
            }
            const hasAgClMolten = /AgCl/.test(ppt) && tempK >= 728;
            if (hasAgClMolten) {
              highTempNotes.push('AgCl 熔点约 728 K（455 °C），当前温度下呈熔融液态 AgCl(l) 而非固态白色沉淀');
            }
            const hasAgNO3Decomp =
              (profiles[i].formula === 'AgNO3' || profiles[j].formula === 'AgNO3') && tempK >= 713;
            if (hasAgNO3Decomp) {
              highTempNotes.push('AgNO₃ 在约 713 K（440 °C）以上进入热分解温区，存在 2AgNO₃ → 2Ag(s) + 2NO₂↑ + O₂↑ 竞争分解风险');
            }
            const hasNaNO3Decomp =
              ((profiles[i].formula === 'NaCl' || profiles[j].formula === 'NaCl') &&
                (profiles[i].formula === 'AgNO3' || profiles[j].formula === 'AgNO3') &&
                tempK >= 653);
            if (hasNaNO3Decomp) {
              highTempNotes.push('副产物 NaNO₃ 在 653 K（380 °C）以上可缓慢部分分解为 NaNO₂ + ½O₂↑');
            }
            if (highTempNotes.length > 0) {
              warnings.push(`超物理边界/高温相变预警：${highTempNotes.join('；')}。`);
            }
            const phaseNote = highTempNotes.length > 0 ? `【高温相态提示：${highTempNotes.join('；')}】` : '';
            pathways.push({
              title: isAboveWaterBp
                ? `高温复分解反应（${cat} + ${an} → ${ppt.replace(/↓.*$/, hasAgClMolten ? '(l)' : '')}）`
                : `离子复分解沉淀（${cat} + ${an} → ${ppt}）`,
              reactionClass: 'ionic_precipitation',
              severity: highTempNotes.length > 0 ? 'warning' : 'info',
              confidenceTier: highTempNotes.length > 0 ? 'competing' : 'high',
              summary: isAboveWaterBp
                ? `${profiles[i].title} 与 ${profiles[j].title} 在 ${Math.round(tempK)} K 下发生复分解生成 ${ppt.replace(/↓.*$/, hasAgClMolten ? '(l)' : '')}。${phaseNote}`
                : `${profiles[i].title} 提供 ${cat} 与 ${profiles[j].title} 提供的 ${an} 结合生成难溶物 ${ppt}（ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
              deltaGKjMol: dg,
              kinetics: kin,
              ...(pptProducts ? { products: pptProducts } : {}),
            });
          }
        }
      }
    }
  }

  // 6) Nucleophilic acyl substitution: 亲核体强度 × 亲电体活性 × 催化剂能垒矩阵
  const hasAcylCatalystInText = /dmap|pyrid|吡啶|h2so4|硫酸|tsoh|hcl|alcl3|bf3|酸催化|碱催化|et3n|三乙胺/i.test(catalyst || '');
  const hasAcylCatalystNode = profiles.some((p) => p.isAcylationCatalyst);
  const hasAcylationCatalyst = hasAcylCatalystInText || hasAcylCatalystNode;
  for (const elec of profiles) {
    if (!elec.isAcylHalide && !elec.isAnhydride) continue;
    for (const nu of profiles) {
      if (elec.id === nu.id || !nu.isAcylNucleophile) continue;
      const strength = nu.acylNucleophileStrength ?? 'alcohol';
      const dg = elec.isAcylHalide
        ? (strength === 'strong' ? -82 : -64)
        : (strength === 'strong' ? -56 : strength === 'phenol_aniline' ? -38 : -44);
      let baseBarrier = 65;
      if (elec.isAcylHalide) {
        baseBarrier = strength === 'strong' ? 30 : strength === 'alcohol' ? 52 : 72;
      } else {
        baseBarrier = strength === 'strong' ? 38 : strength === 'alcohol' ? 92 : 102;
      }
      const barrier = hasAcylationCatalyst ? Math.max(28, baseBarrier - 38) : baseBarrier;
      const kin = buildKineticFromBarrier('acyl_substitution', dg, barrier, tempK);
      const slowHint =
        !hasAcylationCatalyst && barrier >= 90 && tempK < 340
          ? `；当前 ${Math.round(tempK)} K 无催化剂条件下反应缓慢，建议加入 DMAP/吡啶或强酸催化并适当加热`
          : hasAcylationCatalyst
            ? '（已检测到酰化催化剂，活化能垒显著降低）'
            : '';
      const elecNode = nodes.find((n) => n.id === elec.id);
      const nuNode = nodes.find((n) => n.id === nu.id);
      const acylProds = elecNode && nuNode
        ? buildAcylSubstitutionProducts(elecNode.graph, nuNode.graph, elec.title, nu.title)
        : null;
      pathways.push({
        title: `亲核酰基取代（${elec.title} + ${nu.title}）`,
        reactionClass: 'acyl_substitution',
        severity: 'info',
        confidenceTier: 'high',
        summary: `${nu.title} 进攻 ${elec.title} 的高极化酰基碳，经四面体中间体消除离去基团生成酯/酰胺/硫酯（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）${slowHint}。`,
        deltaGKjMol: dg,
        kinetics: kin,
        ...(acylProds ? { products: acylProds } : {}),
      });
    }
  }

  // 7) Alkene electrophilic addition (C=C + Br2/Cl2/HCl/HBr/HI) & Prilezhaev epoxidation (C=C + peroxyacid)
  for (const alk of profiles) {
    if (!alk.hasNonAromaticAlkene) continue;
    for (const elec of profiles) {
      if (alk.id === elec.id) continue;
      if (elec.isPeroxyacid) {
        const dg = -165;
        const kin = estimateKineticBarrierBep('alkene_electrophilic_addition', dg, tempK);
        const alkNode = nodes.find((n) => n.id === alk.id);
        const elecNode = nodes.find((n) => n.id === elec.id);
        const epoxProds = alkNode && elecNode
          ? buildAlkeneEpoxidationProducts(alkNode.graph, elecNode.graph, alk.title, elec.title)
          : null;
        pathways.push({
          title: `Prilezhaev 烯烃环氧化（${alk.title} + ${elec.title}）`,
          reactionClass: 'alkene_electrophilic_addition',
          severity: 'info',
          confidenceTier: 'high',
          summary: `过氧酸 ${elec.title} 通过协同蝴蝶过渡态向 ${alk.title} 的 C=C 双键传递亲电氧，生成环氧化物与对应羧酸副产物（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
          deltaGKjMol: dg,
          kinetics: kin,
          ...(epoxProds ? { products: epoxProds } : {}),
        });
        continue;
      }
      if (!elec.isAlkeneElectrophile) continue;
      const dg = -95;
      const kin = estimateKineticBarrierBep('alkene_electrophilic_addition', dg, tempK);
      const alkNode = nodes.find((n) => n.id === alk.id);
      const elecNode = nodes.find((n) => n.id === elec.id);
      const alkProds = alkNode && elecNode
        ? buildAlkeneAdditionProducts(alkNode.graph, elecNode.graph, alk.title, elec.title)
        : null;
      pathways.push({
        title: `烯烃亲电加成（${alk.title} + ${elec.title}）`,
        reactionClass: 'alkene_electrophilic_addition',
        severity: 'info',
        confidenceTier: 'high',
        summary: `${alk.title} 的 π 键进攻亲电试剂 ${elec.title}，按马氏规则/反式加成生成卤代烷（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
        deltaGKjMol: dg,
        kinetics: kin,
        ...(alkProds ? { products: alkProds } : {}),
      });
    }
  }

  // 8) Carbonyl nucleophilic reduction & addition (aldehyde/ketone + BH4-/AlH4-/HCN/RNH2)
  for (const carb of profiles) {
    if (!carb.hasAldehydeOrKetone) continue;
    for (const nu of profiles) {
      if (carb.id === nu.id) continue;
      if (nu.isHydrideDonor) {
        const dg = -110;
        const kin = estimateKineticBarrierBep('carbonyl_reduction', dg, tempK);
        const carbNode = nodes.find((n) => n.id === carb.id);
        const nuNode = nodes.find((n) => n.id === nu.id);
        const redProds = carbNode && nuNode
          ? (buildComplexHydrideReductionProducts(carbNode.graph, nuNode.graph, carb.title, nu.title)
            ?? buildCarbonylReductionProducts(carbNode.graph, carb.title))
          : carbNode
            ? buildCarbonylReductionProducts(carbNode.graph, carb.title)
            : null;
        pathways.push({
          title: `羰基氢负离子还原（${carb.title} + ${nu.title}）`,
          reactionClass: 'carbonyl_reduction',
          severity: 'info',
          confidenceTier: 'high',
          summary: `${nu.title} 向 ${carb.title} 的羰基碳转移氢负离子，还原为相应醇/烷氧金属氢化物中间体（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
          deltaGKjMol: dg,
          kinetics: kin,
          ...(redProds ? { products: redProds } : {}),
        });
      } else if (nu.isGrignardReagent) {
        const dg = -135;
        const kin = estimateKineticBarrierBep('carbonyl_addition', dg, tempK);
        const carbNode = nodes.find((n) => n.id === carb.id);
        const nuNode = nodes.find((n) => n.id === nu.id);
        const grigProds = carbNode && nuNode
          ? buildGrignardAdditionProducts(carbNode.graph, nuNode.graph, carb.title, nu.title)
          : null;
        pathways.push({
          title: `格氏试剂 1,2-亲核加成（${carb.title} + ${nu.title}）`,
          reactionClass: 'carbonyl_addition',
          severity: 'info',
          confidenceTier: 'high',
          summary: `格氏试剂 ${nu.title} 的碳负离子端亲核进攻 ${carb.title} 羰基碳，经六元环过渡态生成烷氧卤化镁中间体（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
          deltaGKjMol: dg,
          kinetics: kin,
          ...(grigProds ? { products: grigProds } : {}),
        });
      } else if (nu.isCarbonylNucleophile) {
        const dg = -35;
        const kin = estimateKineticBarrierBep('carbonyl_addition', dg, tempK);
        const carbNode = nodes.find((n) => n.id === carb.id);
        const nuNode = nodes.find((n) => n.id === nu.id);
        const addProds = carbNode && nuNode
          ? buildCarbonylAdditionProducts(carbNode.graph, nuNode.graph, carb.title, nu.title)
          : null;
        pathways.push({
          title: `羰基亲核加成/缩合（${carb.title} + ${nu.title}）`,
          reactionClass: 'carbonyl_addition',
          severity: 'info',
          confidenceTier: 'high',
          summary: `${nu.title} 亲核进攻 ${carb.title} 羰基碳，生成氰醇或亚胺加成产物（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
          deltaGKjMol: dg,
          kinetics: kin,
          ...(addProds ? { products: addProds } : {}),
        });
      }
    }
  }

  // 8b) Selective mild alcohol oxidation (active MnO2 + benzylic/allylic primary or secondary alcohol -> aldehyde/ketone + MnO + H2O)
  for (const ox of profiles) {
    const isMnO2 = ox.formula === 'MnO2' || ox.formula === 'O2Mn';
    if (!isMnO2) continue;
    for (const alc of profiles) {
      if (alc.id === ox.id || !alc.hasAlcoholOh) continue;
      const alcNode = nodes.find((n) => n.id === alc.id);
      if (!alcNode) continue;
      const oxRes = buildSelectiveAlcoholOxidationProducts(alcNode.graph, alc.title, ox.title, {
        requireActivated: true,
        oxidantKind: 'mno2',
      });
      if (!oxRes) continue;
      const dg = -115;
      const kin = estimateKineticBarrierBep('redox_inorganic', dg, tempK);
      const siteZh = oxRes.siteKind === 'benzylic' ? '苄位' : '烯丙位';
      const targetZh = oxRes.isAldehyde ? '醛' : '酮';
      pathways.push({
        title: `活性 MnO₂ 选择性氧化${siteZh}醇为${targetZh}（${alc.title} + ${ox.title}）`,
        reactionClass: 'redox_inorganic',
        severity: 'info',
        confidenceTier: 'high',
        summary: `活性 ${ox.title} 在室温（无溶剂研磨或 DCM/正己烷等非质子介质）下作为化学计量温和氧化剂，通过表面自由基脱氢机理专一性氧化 ${alc.title} 的${siteZh}羟基，高选择性生成相应${targetZh}并伴生 MnO 与 H₂O，且不会进一步过氧化为羧酸（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
        deltaGKjMol: dg,
        kinetics: kin,
        products: oxRes.products,
      });
    }
  }

  // 8c) Catalytic & high-T thermal disproportionation of hydrogen peroxide (2 H2O2 --(MnO2 / KI / Fe / Cu / Pt / Pd / Ag / Δ)--> 2 H2O + O2↑)
  for (const h2o2 of profiles) {
    if (h2o2.formula !== 'H2O2') continue;
    const cat = profiles.find((p) => {
      if (p.id === h2o2.id) return false;
      const f = p.formula;
      return (
        f === 'MnO2' ||
        f === 'O2Mn' ||
        f === 'KI' ||
        f === 'IK' ||
        f === 'NaI' ||
        f === 'INa' ||
        f === 'Pt' ||
        f === 'Pd' ||
        f === 'Ag' ||
        f === 'Fe' ||
        f === 'FeCl3' ||
        f === 'Cl3Fe' ||
        f === 'Fe2O3' ||
        f === 'CuO' ||
        f === 'CuSO4' ||
        f === 'CuO4S' ||
        (tempK >= 353 && p.cations.includes('Ag+'))
      );
    });
    const isThermalDecomp = !cat && tempK >= 400;
    const hasAcidForIodideRedox =
      profiles.some((p) => p.formula === 'H2O4S' || p.formula === 'ClH' || p.formula === 'HNO3' || (p.pkaAcid !== null && p.pkaAcid <= 0)) &&
      profiles.some((p) => p.anions.includes('I-') || p.formula === 'IK' || p.formula === 'INa' || p.formula === 'HI');
    if ((!cat && !isThermalDecomp) || hasAcidForIodideRedox) continue;
    const h2oGraph = buildStandardSmallGraph('H2O');
    const o2Graph = buildStandardSmallGraph('O2');
    if (h2oGraph && o2Graph) {
      const dg = -233.6;
      const kin = estimateKineticBarrierBep('redox_inorganic', dg, tempK);
      pathways.push({
        title: cat
          ? `过氧化氢催化歧化分解（2 ${h2o2.title} —[${cat.title}]→ 2 H₂O + O₂↑）`
          : `过氧化氢高温热分解（2 ${h2o2.title} —[Δ]→ 2 H₂O + O₂↑）`,
        reactionClass: 'redox_inorganic',
        severity: 'warning',
        confidenceTier: 'high',
        summary: cat
          ? `${cat.title} 作为高效多相/均相催化剂大幅降低 O–O 过氧键均裂与歧化能垒，在 ${tempK} K 下催化过氧化氢剧烈放热分解为水与氧气（2 H₂O₂ → 2 H₂O + O₂↑，ΔrG° ≈ -233.6 kJ/mol，ΔrH° ≈ -196.4 kJ/mol，${kin.halfLifeLabel}）；催化剂 ${cat.title} 本身不被消耗。`
          : `高温（${Math.round(tempK)} K ≥ 400 K）下过氧化氢弱 O–O 键发生剧烈自加速放热歧化分解（2 H₂O₂ → 2 H₂O + O₂↑，ΔrG° ≈ -233.6 kJ/mol，ΔrH° ≈ -196.4 kJ/mol，${kin.halfLifeLabel}）。`,
        deltaGKjMol: dg,
        kinetics: kin,
        participatingNodeIds: [h2o2.id],
        ...(cat ? { catalystIds: [cat.id] } : {}),
        reactantCoeffs: [2],
        products: [
          {
            graph: h2oGraph,
            title: '水',
            coeff: 2,
            notes: `过氧化氢歧化分解生成的水`,
          },
          {
            graph: o2Graph,
            title: '氧气',
            coeff: 1,
            notes: `过氧化氢歧化剧烈放气逸出的 O₂`,
          },
        ],
      });
    }
  }

  // 8c-2) 强氧化性卤素单质与过氧化氢氧化还原（Cl2/Br2 + H2O2 -> 2 HX + O2↑，E°(Cl2/Cl-)=+1.36 V, E°(Br2/Br-)=+1.07 V > E°(O2/H2O2)=+0.695 V）
  for (const h2o2 of profiles) {
    if (h2o2.formula !== 'H2O2') continue;
    for (const hal of profiles) {
      if (hal.id === h2o2.id) continue;
      if (hal.formula !== 'Cl2' && hal.formula !== 'Br2') continue;
      const isCl2 = hal.formula === 'Cl2';
      const hxKey = isCl2 ? 'HCl' : 'HBr';
      const hxGraph = buildStandardSmallGraph(hxKey, `redox-h2o2-${hxKey.toLowerCase()}`);
      const o2Graph = buildStandardSmallGraph('O2', 'redox-h2o2-hal-o2');
      if (!hxGraph || !o2Graph) continue;
      const dg = isCl2 ? -128.0 : -72.0;
      const kin = estimateKineticBarrierBep('redox_inorganic', dg, tempK);
      pathways.push({
        title: `卤素氧化过氧化氢（${hal.title} + ${h2o2.title} → 2 ${hxKey} + O₂）`,
        reactionClass: 'redox_inorganic',
        severity: 'warning',
        confidenceTier: 'high',
        summary: `${hal.title}（E° = ${isCl2 ? '+1.36' : '+1.07'} V）强于过氧化氢还原电对 O₂/H₂O₂（E° = +0.695 V），迅速将 H₂O₂ 氧化为 O₂↑ 并自身还原为 ${hxKey}（ΔrG° ≈ ${dg} kJ/mol，${kin.halfLifeLabel}）。`,
        deltaGKjMol: dg,
        kinetics: kin,
        participatingNodeIds: [hal.id, h2o2.id],
        reactantCoeffs: [1, 1],
        products: [
          { graph: hxGraph, title: isCl2 ? '氯化氢' : '溴化氢', coeff: 2, notes: `${hal.title} 得电子还原产物` },
          { graph: o2Graph, title: '氧气', coeff: 1, notes: 'H₂O₂ 失电子氧化释放的 O₂↑' },
        ],
      });
    }
  }

  // 8c-3) Scheele 实验室制氯（MnO2 + 4 HCl(浓) --(Δ, T >= 333 K)--> MnCl2 + Cl2↑ + 2 H2O）
  // 由 Nernst 方程按 HCl 浓度与水活度自动分流：稀盐酸 (1 M) 下 ΔE < 0 不反应，浓盐酸 (12 M) + 加热下 ΔE > 0 放出 Cl₂↑
  if (tempK >= 333 && (solvent === 'water' || solvent === 'neat')) {
    const mno2 = profiles.find((p) => p.formula === 'MnO2' || p.formula === 'O2Mn');
    const hcl = profiles.find((p) => p.formula === 'ClH' || p.formula === 'HCl');
    if (mno2 && hcl) {
      const hclNode = nodes.find((n) => n.id === hcl.id);
      const nernst = evaluateNernstAcidRedox('mno2_hcl', hclNode, tempK, solvent);
      if (nernst.spontaneous) {
        const mncl2 = buildFullIonPairGraph('Mn2+', 'Cl-', 'scheele-mncl2');
        const cl2 = buildStandardSmallGraph('Cl2', 'scheele-cl2');
        const h2o = buildStandardSmallGraph('H2O', 'scheele-h2o');
        if (mncl2 && cl2 && h2o) {
          const dg = Math.round(-2 * 96.485 * nernst.deltaEV * 10) / 10;
          const kin = estimateKineticBarrierBep('redox_inorganic', dg, tempK);
          pathways.push({
            title: `二氧化锰氧化浓盐酸制氯气（${mno2.title} + 4 ${hcl.title} —[Δ]→ MnCl₂ + Cl₂ + 2 H₂O）`,
            reactionClass: 'redox_inorganic',
            severity: 'warning',
            confidenceTier: 'high',
            summary: `${nernst.detail}。加热条件（${Math.round(tempK)} K ≥ 333 K）下高浓度 [H⁺]/[Cl⁻] 使电势反转，二氧化锰将浓盐酸中的 Cl⁻ 氧化为黄绿色有毒氯气 Cl₂↑（稀盐酸因 ΔE < 0 无法发生此反应，${kin.halfLifeLabel}）。`,
            deltaGKjMol: dg,
            kinetics: kin,
            participatingNodeIds: [mno2.id, hcl.id],
            reactantCoeffs: [1, 4],
            products: [
              { graph: mncl2, title: '氯化锰', coeff: 1, notes: 'Mn(IV) 还原生成的二价锰盐' },
              { graph: cl2, title: '氯气', coeff: 1, notes: 'Cl⁻ 氧化逸出的剧毒黄绿色气体 Cl₂↑' },
              { graph: h2o, title: '水', coeff: 2, isByproduct: true, notes: '氧原子质子化生成的水' },
            ],
          });
        }
      }
    }
  }

  // 8c-4) β-二羧酸（丙二酸类，T >= 403 K）与 β-酮酸（T >= 333 K）热脱羧（经六元环协同过渡态定量释出 CO2↑）
  for (const acidProf of profiles) {
    if (tempK < 333) break;
    const acidNode = nodes.find((n) => n.id === acidProf.id);
    if (!acidNode) continue;
    const decarb = buildThermalDecarboxylationProducts(acidNode.graph, acidProf.title);
    if (!decarb) continue;
    const thresholdK = decarb.kind === 'malonic' ? 403 : 333;
    if (tempK < thresholdK) continue;
    const dg = -45.0;
    const kin = estimateKineticBarrierBep('elimination_decarboxylation', dg, tempK);
    const kindZh = decarb.kind === 'malonic' ? 'β-二羧酸（丙二酸型）' : 'β-酮酸';
    pathways.push({
      title: `${kindZh}热脱羧（${acidProf.title} —[Δ]→ ${decarb.products[0].title} + CO₂）`,
      reactionClass: 'thermal_decarboxylation',
      severity: 'info',
      confidenceTier: 'high',
      summary: `${acidProf.title} 分子内 β-羰基/羧基与羧基形成分子内氢键六元环协同过渡态，在加热条件（${Math.round(tempK)} K ≥ ${thresholdK} K）下发生不可逆热脱羧，定量生成${decarb.products[0].title}并放出 CO₂↑（ΔrG° ≈ ${dg} kJ/mol，熵增驱动，${kin.halfLifeLabel}）。`,
      deltaGKjMol: dg,
      kinetics: kin,
      participatingNodeIds: [acidProf.id],
      reactantCoeffs: [1],
      products: decarb.products,
    });
  }

  // 8d) 卤酸盐固相双温区热分解（2 KClO3 -> 2 KCl + 3 O2 / 2 NaClO3 -> 2 NaCl + 3 O2）
  // 固相/无溶剂（或高温 >= 430 K 干烧无水相）加热条件下生效：无催化剂 >= 650 K，同锅存在 MnO2/Fe2O3/CuO 催化剂时降至 >= 430 K（约 157 °C）
  const hasExplicitWaterNode = profiles.some((p) => p.formula === 'H2O' || p.formula === 'OH2');
  const isDryOrHighTempHalate = solvent === 'neat' || (tempK >= 430 && !hasExplicitWaterNode);
  for (const halate of profiles) {
    const isKClO3 = halate.formula === 'ClKO3' || halate.formula === 'KClO3';
    const isNaClO3 = halate.formula === 'ClNaO3' || halate.formula === 'NaClO3';
    if (!isKClO3 && !isNaClO3) continue;
    const cat = profiles.find((p) => {
      if (p.id === halate.id) return false;
      const f = p.formula;
      return f === 'MnO2' || f === 'O2Mn' || f === 'Fe2O3' || f === 'O3Fe2' || f === 'CuO' || f === 'OCu';
    });
    const thresholdK = cat ? 430 : 650;
    if (!isDryOrHighTempHalate || tempK < thresholdK) {
      warnings.push(
        cat
          ? `${halate.title} + ${cat.title} 为固相催化热分解反应，当前条件（${Math.round(tempK)} K）未达分解阈值，请切换「无溶剂」并加热至 ≥ 430 K（约 157 °C）方可催化分解生成 ${isKClO3 ? 'KCl' : 'NaCl'} + O₂`
          : `${halate.title} 无催化固相热分解需使用「无溶剂」并加热至 ≥ 650 K（约 377 °C），或加入 MnO₂ 催化剂后在 ≥ 430 K 即可分解`
      );
      continue;
    }
    const saltKey = isKClO3 ? 'KCl' : 'NaCl';
    const saltTitle = isKClO3 ? '氯化钾' : '氯化钠';
    const saltGraph = buildStandardSmallGraph(saltKey);
    const o2Graph = buildStandardSmallGraph('O2');
    if (saltGraph && o2Graph) {
      const dg = -224.0;
      const kin = estimateKineticBarrierBep('redox_inorganic', dg, tempK);
      pathways.push({
        title: cat
          ? `氯酸盐催化固相热分解（2 ${halate.title} —[${cat.title}, Δ]→ 2 ${saltKey} + 3 O₂）`
          : `氯酸盐高温热分解（2 ${halate.title} —[Δ]→ 2 ${saltKey} + 3 O₂）`,
        reactionClass: 'redox_inorganic',
        severity: 'warning',
        confidenceTier: 'high',
        summary: cat
          ? `${cat.title} 作为多相催化剂将氯酸盐 Cl–O 键热裂解温度降至约 430–473 K，在 ${Math.round(tempK)} K 固相加热下催化 ${halate.title} 分解为 ${saltTitle} 与氧气（2 ${isKClO3 ? 'KClO₃' : 'NaClO₃'} → 2 ${saltKey} + 3 O₂，ΔrG° ≈ -224 kJ/mol，${kin.halfLifeLabel}）；催化剂 ${cat.title} 不消耗。`
          : `无溶剂高温（${Math.round(tempK)} K ≥ 650 K）下 ${halate.title} 经熔融歧化与热分解转化为 ${saltTitle} 与氧气（2 ${isKClO3 ? 'KClO₃' : 'NaClO₃'} → 2 ${saltKey} + 3 O₂，ΔrG° ≈ -224 kJ/mol，${kin.halfLifeLabel}；中温段可伴生高氯酸盐中间体）。`,
        deltaGKjMol: dg,
        kinetics: kin,
        participatingNodeIds: [halate.id],
        ...(cat ? { catalystIds: [cat.id] } : {}),
        reactantCoeffs: [2],
        products: [
          {
            graph: saltGraph,
            title: saltTitle,
            coeff: 2,
            notes: `${halate.title} 固相热分解生成的卤化盐`,
          },
          {
            graph: o2Graph,
            title: '氧气',
            coeff: 3,
            notes: `${halate.title} 热分解剧烈释放的 O₂(g)`,
          },
        ],
      });
    }
  }

  // 9) SN2 nucleophilic substitution (primary/secondary sp3 C-X + strong nucleophile)
  for (const sub of profiles) {
    if (!sub.hasSn2AlkylHalide) continue;
    for (const nu of profiles) {
      if (sub.id === nu.id || !nu.isSn2Nucleophile) continue;
      // Avoid degenerate halide self-exchange (e.g. R-Cl + Cl- or R-I + I-)
      if (nu.sn2NuHalogenZ !== null && sub.sn2LeavingHalogenZ !== null && nu.sn2NuHalogenZ <= sub.sn2LeavingHalogenZ) {
        continue;
      }
      const dg = -55;
      const kin = estimateKineticBarrierBep('sn2_nucleophilic', dg, tempK);
      const subNode = nodes.find((n) => n.id === sub.id);
      const nuNode = nodes.find((n) => n.id === nu.id);
      const sn2Prods = subNode && nuNode
        ? buildSn2Products(subNode.graph, nuNode.graph, sub.title, nu.title)
        : null;
      pathways.push({
        title: `SN2 双分子亲核取代（${sub.title} + ${nu.title}）`,
        reactionClass: 'sn2_nucleophilic',
        severity: 'info',
        confidenceTier: 'high',
        summary: `${nu.title} 从背面进攻 ${sub.title} 的 sp³ 卤代碳并协同离去卤素离子（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
        deltaGKjMol: dg,
        kinetics: kin,
        ...(sn2Prods ? { products: sn2Prods } : {}),
      });
    }
  }

  // 10) Brønsted acid-base proton transfer (ΔpKa > 2, skip if already captured as hydride quench)
  const hasHydrideQuench = pathways.some((p) => p.reactionClass === 'hydride_quench');
  if (!hasHydrideQuench) {
    for (const acid of profiles) {
      if (acid.pkaAcid === null) continue;
      for (const base of profiles) {
        if (acid.id === base.id || base.pkaConjAcid === null) continue;
        // 氧化还原前置门控（General Redox Override Gate）：
        // 氧化性酸（HNO3 / 浓 H2SO4 / HClO / HClO3 / HClO4）遇低价还原性金属/氢氧化物/硫化物/亚硫酸盐/碘化物时，
        // 禁止被 pKa-Eq 酸碱质子转移抢占，强制交由氧化还原 / 无机 GEM 引擎求解。
        const isOxAcid =
          acid.formula === 'HNO3' ||
          acid.formula === 'ClHO' ||
          acid.formula === 'ClHO3' ||
          acid.formula === 'ClHO4' ||
          (acid.formula === 'H2O4S' && (/浓|conc|发烟/i.test(acid.title) || solvent === 'neat'));
        const isLowValentReductant =
          /^(FeH2O2|FeO|FeS|FeCl2|Cl2Fe|FeO4S|FeSO4|Cu2O|CuCl|ClCu|SnCl2|Cl2Sn|SnO|MnO|MnH2O2|CrCl2|Na2O3S|Na2SO3|Na2O3S2|H2S|Na2S|K2S|IK|INa|KI|NaI)$/.test(base.formula) ||
          /亚铁|Fe\(II\)|亚锡|亚铜|亚硫|硫代硫酸|硫化/.test(base.title) ||
          base.anions.some((an) => an === 'I-' || an === 'S2-' || an === 'SO3 2-' || an === 'S2O3 2-') ||
          base.cations.some((ca) => ca === 'Fe2+' || ca === 'Cu+' || ca === 'Sn2+');
        if (isOxAcid && isLowValentReductant) continue;
        // 多元难溶金属氢氧化物（如 Fe(OH)2, Al(OH)3, Mg(OH)2, Cu(OH)2, Zn(OH)2）不可停留在单质子化 FeH3O2+，交由完整中和/GEM 处理
        const isPolyMetalHydroxide = /^(FeH2O2|FeH3O3|AlH3O3|CuH2O2|H2O2Zn|H2MgO2|CaH2O2|BaH2O2|BeH2O2)$/.test(base.formula);
        if (isPolyMetalHydroxide && acid.pkaAcid <= 0) continue;
        // 碳酸盐/碳酸氢盐与酸反应需释放 CO2，交给完整酸解/气体逸出通道
        if (base.anions.some((an) => an === 'CO3^2-' || an === 'CO3 2-' || an === 'HCO3-') && acid.pkaAcid <= 5.0) continue;
        // 含氧强酸根/硅酸盐/氯酸盐等在强酸下不得停留在单步质子转移（交给氧化还原/强酸制弱酸）
        if ((base.formula === 'ClKO3' || base.formula === 'ClNaO3' || base.formula === 'Na2O3Si') && acid.pkaAcid <= 0) continue;
        // 中性醚类/酯类溶剂（共轭酸 pKaH < -1.0，除 DMSO + 浓硫酸高危特例外）常温下作惰性溶剂，不成可分离酸碱盐
        if (base.pkaConjAcid < -1.0 && !(base.formula === 'C2H6OS' && acid.formula === 'H2O4S')) continue;
        // Do not emit acid-base for pure acyl substitution / carbonyl addition pairs unless ΔpKa is genuinely > 2
        const dpka = base.pkaConjAcid - acid.pkaAcid;
        // 勒夏特列挥发驱动（统一物理判据）：当共轭酸在常温附近易挥发逸出（CO2/H2CO3、HN3 37°C、HCN 26°C、H2S -60°C、HF 19.5°C、HSCN）
        // 时，产物气体/蒸气逸出可推动 ΔpKa 接近 0 甚至略负的可逆质子转移平衡。
        const isVolatileConjAcidBase =
          base.isAzide ||
          (base.pkaConjAcid >= 6.0 && base.pkaConjAcid <= 6.5) ||
          base.anions.includes('F-') ||
          (base.anions.includes('SCN-') && acid.pkaAcid <= 0.6);
        const minDpka = acid.pkaAcid <= -2.0
          ? 0.5
          : base.isAzide
            ? -1.2
            : isVolatileConjAcidBase
              ? 0.4
              : 2.0;
        if (dpka > minDpka) {
          const dg = Math.round(-5.708 * dpka * (tempK / 298.15) * 10) / 10;
          const rawKin = estimateKineticBarrierBep('acid_base', dg, tempK);
          const isDmsoH2so4 = (base.formula === 'C2H6OS' && acid.formula === 'H2O4S');
          const isAzideAcid = base.isAzide && acid.pkaAcid <= 5.5;
          const isCyanideAcid =
            base.pkaConjAcid !== null &&
            Math.abs(base.pkaConjAcid - 9.21) < 0.05 &&
            acid.pkaAcid <= 2.0;
          const isThiocyanateAcid = base.anions.includes('SCN-') && acid.pkaAcid <= 0.6;
          const isConcH2so4 = acid.formula === 'H2O4S';
          const isNeatHeterogeneousTransfer =
            solvent === 'neat' &&
            ((isThiocyanateAcid && isConcH2so4) ||
              base.anions.length > 0 ||
              base.cations.length > 0);
          const kin = isNeatHeterogeneousTransfer
            ? { ...rawKin, halfLifeLabel: '本征瞬时；表观受溶解/传质控制' }
            : rawKin;
          const extraNote = isDmsoH2so4
            ? '；DMSO 亚砜氧被浓硫酸快速质子化生成 [Me₂S⁺–OH] HSO₄⁻ 凝聚相离子对盐（强烈放热）；若受热（>330 K）易进一步触发 Pummerer 重排与氧化分解（析出 SO₂ / Me₂S）'
            : isAzideAcid
              ? `；⚠ 剧毒易爆气体高危警示（NFPA 健康 4 / 反应性 4）：质子转移平衡释放剧毒且对热/震动高度敏感的挥发性叠氮酸（HN₃↑，沸点 37 °C，pKₐ ≈ 4.65）${dpka < 1.0 ? '；二者 pKₐ 接近，呈可逆平衡，但酸过量或 HN₃ 挥发逸出会持续推动平衡右移' : ''}`
              : isCyanideAcid
                ? `；⚠ 剧毒气体高危警示（NFPA 健康 4 / GHS 急性毒性 1 类）：瞬间放出剧毒易挥发氰化氢（HCN↑，沸点 25.6 °C）${isConcH2so4 ? '，在浓硫酸强脱水作用下还会进一步水解/分解放出剧毒一氧化碳（CO↑）与硫酸氢铵（NH₄HSO₄）' : ''}`
                : isThiocyanateAcid
                  ? isConcH2so4
                    ? '；质子化主导互变异构体为异硫氰酸（HNCS，H–N=C=S，气相及低温下比硫醇式 HSCN 稳定约 50–60 kJ/mol）与硫酸氢钾/钠（KHSO₄/NaHSO₄）；⚠ 无溶剂浓硫酸高危警示：固-液混合伴随剧烈放热且受传质/散热控制，绝非安静中和——含微量水时易酸水解逸出剧毒羰基硫（COS↑），高浓度 HNCS 常温极易自发聚合析出剧毒 HCN↑ 与 CS₂，浓硫酸还可氧化 SCN⁻/HNCS 放出刺激性 SO₂↑ 并析出硫磺'
                    : '；质子化主导互变异构体为易挥发且低温下易聚合的异硫氰酸（HNCS，H–N=C=S）与对应酸的碱金属盐，气体逸出与减压显著推动平衡右移'
                  : '';
          // 用增强版质子转移图重写器（按评分降序选最高分负电荷/碱位点，防止误选羧酸根的 =O）
          const acidProtonSite = [...acid.acceptorSites]
            .filter((s) => s.role === 'acidic_proton')
            .sort((x, y) => y.score - x.score)[0];
          const baseDonorSite = [...base.donorSites]
            .sort((x, y) => y.score - x.score)[0]
            ?? base.acceptorSites.find((s) => s.role === 'lone_pair_donor');
          const acidNodeRef = nodes.find((n) => n.id === acid.id);
          const baseNodeRef = nodes.find((n) => n.id === base.id);
          let ptProducts: PathwayProductSpec[] | undefined;
          if (acidProtonSite && baseDonorSite && acidNodeRef && baseNodeRef) {
            ptProducts = buildEnhancedProtonTransferProducts(
              acidNodeRef.graph,
              acidProtonSite.atomId,
              acid.title,
              baseNodeRef.graph,
              baseDonorSite.atomId,
              base.title
            ) ?? undefined;
          }
          const dpkaLabel = `${dpka >= 0 ? '+' : ''}${dpka.toFixed(1)}`;
          const heteroNote = isNeatHeterogeneousTransfer ? '；无溶剂/固-液体系表观速率受溶解与传质控制' : '';
          const thermoPhrase =
            dpka > 0
              ? `本征质子转移热力学自发（ΔG ≈ ${dg} kJ/mol，本征 ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol${heteroNote}）`
              : `ΔpKa 接近平衡（受挥发或过量驱动）（ΔG ≈ ${dg} kJ/mol，本征 ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol${heteroNote}）`;
          pathways.push({
            title: isCyanideAcid
              ? `剧烈酸碱质子转移（${acid.title} + ${base.title} → 逸出剧毒 HCN↑，ΔpKa ≈ ${dpkaLabel}）`
              : `酸碱质子转移成盐（${acid.title} + ${base.title}，ΔpKa ≈ ${dpkaLabel}）`,
            reactionClass: 'acid_base',
            severity:
              isCyanideAcid || (isThiocyanateAcid && isConcH2so4)
                ? 'danger'
                : isDmsoH2so4 && tempK >= 330
                  ? 'warning'
                  : 'info',
            confidenceTier: isThiocyanateAcid && isConcH2so4 ? 'competing' : 'high',
            summary: `ΔpKa ≈ ${dpkaLabel}（水相参考尺度估算），${thermoPhrase}${extraNote}。`,
            deltaGKjMol: dg,
            kinetics: kin,
            ...(ptProducts ? { products: ptProducts } : {}),
          });
          if (isDmsoH2so4 && tempK >= 330) {
            const pKin = buildKineticFromBarrier('pummerer_decomposition', -85, 88, tempK);
            pathways.push({
              title: '受热副反应预警：Pummerer 重排与浓硫酸氧化分解',
              reactionClass: 'pummerer_decomposition',
              severity: 'danger',
              confidenceTier: 'competing',
              summary: `在 ${Math.round(tempK)} K 加热条件下，质子化 DMSO 易脱水发生 Pummerer 重排并被浓硫酸氧化分解，放出 SO₂、Me₂S 并伴随失控放热风险。`,
              deltaGKjMol: -85,
              kinetics: pKin,
            });
          }
        }
      }
    }
  }

  // 10b) Anti-Hückel (4n) antiaromatic instability detection
  for (const sp of profiles) {
    if (sp.hasAntiaromaticRing) {
      const antiRing = sp.huckelRings.find((r) => r.classification === 'antiaromatic');
      const dg = -135;
      const kin = estimateKineticBarrierBep('antiaromatic_instability', dg, tempK);
      const gapInfo = sp.fmo ? `，HMO HOMO-LUMO 能隙 = ${sp.fmo.homoLumoGapBeta.toFixed(2)} |β|` : '';
      pathways.push({
        title: `反休克尔 4n 反芳香高危不稳定（${sp.title}，${antiRing?.ruleLabel ?? '4nπ'}）`,
        reactionClass: 'antiaromatic_instability',
        severity: 'danger',
        confidenceTier: 'competing',
        summary: `${sp.title} 含 ${antiRing?.ruleLabel ?? '4nπ 反芳香环'}${gapInfo}，电子高度去稳定化，常温下易发生自二聚或开环淬灭，经验估算 ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol。`,
        deltaGKjMol: dg,
        kinetics: kin,
      });
    }
  }

  // 10c) FMO-guided Diels-Alder [4+2] cycloaddition:
  //   (1) 活化亲双烯体（如马来酸酐、烯酮）：低 LUMO，298 K 即可快速协同 [4+2] 环加成（主产物 endo）；
  //   (2) 未活化普通烯烃（如乙烯 + 1,3-丁二烯）：热力学强放能（ΔrG° ≈ -110 kJ/mol @ 298 K）但 HOMO-LUMO 能隙大、
  //       动力学能垒高（ΔG‡ ≈ 155 kJ/mol），常温停滞；需升温至 ≥ 453 K（常规 ≥ 473 K）并加压方可推进，且伴随二烯自二聚竞争。
  for (const diene of profiles) {
    if (!diene.hasConjugatedDiene) continue;
    for (const dienophile of profiles) {
      if (diene.id === dienophile.id) continue;
      const isActivatedDp = dienophile.hasEnoneDienophile;
      const isUnactivatedAlkeneDp = !isActivatedDp && dienophile.hasNonAromaticAlkene && !dienophile.hasConjugatedDiene;
      if (!isActivatedDp && !isUnactivatedAlkeneDp) continue;

      const fmoDetail = diene.fmo && dienophile.fmo
        ? `（FMO: HOMO_diene=${diene.fmo.homoEnergyBeta.toFixed(2)}|β|, LUMO_dienophile=${dienophile.fmo.lumoEnergyBeta.toFixed(2)}|β|）`
        : '';
      const dieneNode = nodes.find((n) => n.id === diene.id);
      const dpNode = nodes.find((n) => n.id === dienophile.id);

      if (isActivatedDp) {
        const dg = -92;
        const kin = estimateKineticBarrierBep('diels_alder_cycloaddition', dg, tempK);
        const daProds = dieneNode && dpNode
          ? buildDielsAlderProducts(dieneNode.graph, dpNode.graph, diene.title, dienophile.title)
          : null;
        const isCpdMaleic = diene.formula === 'C5H6' && dienophile.formula === 'C4H2O3';
        const opWarning = isCpdMaleic
          ? solvent === 'neat'
            ? '；工艺警示：无溶剂等摩尔直混放热剧烈，易引起环戊二烯（bp 41–42 °C）沸腾挥发，实操建议乙酸乙酯/甲苯稀释并冰浴控温（且纯环戊二烯室温放置会缓慢自二聚为双环戊二烯）'
            : '；动力学主产物为 endo（内型）纳迪克酸酐，注意环戊二烯需现蒸现用以防自二聚'
          : '';
        pathways.push({
          title: `Diels–Alder [4+2] 环加成（${diene.title} + ${dienophile.title}）`,
          reactionClass: 'diels_alder_cycloaddition',
          severity: 'info',
          confidenceTier: 'high',
          summary: `共轭二烯 ${diene.title} 与缺电子亲双烯体 ${dienophile.title} 前线轨道对称性允许一步协同 [4+2] 环加成${fmoDetail}（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}${opWarning}）。`,
          deltaGKjMol: dg,
          kinetics: kin,
          ...(daProds ? { products: daProds } : {}),
        });
      } else {
        // 未活化 Diels–Alder：气相标准 ΔH° ≈ -166 kJ/mol, ΔS° ≈ -187 J/(mol·K) -> ΔG(298K) ≈ -110 kJ/mol, ΔG(473K) ≈ -78 kJ/mol
        const dgUnact = Math.round((-166 + (tempK * 0.187)) * 10) / 10;
        const eaUnact = 115; // kJ/mol 气相活化能
        const barrierUnact = Math.round((eaUnact + tempK * 0.14) * 10) / 10; // 298 K 下 ΔG‡ ≈ 156.7 kJ/mol
        if (tempK < 453) {
          return {
            confidenceTier: 'high',
            profiles,
            pathways: [],
            curvedArrowSuggestions: [],
            warnings: [],
            recommendedSolvent,
            stage1Verdict: {
              kind: 'sterically_blocked',
              title: `未活化 Diels–Alder [4+2]（动力学受阻：${diene.title} + ${dienophile.title}）`,
              summary: `${diene.title} + ${dienophile.title} 在 ${Math.round(tempK)} K 下热力学强放能（ΔrG° ≈ ${dgUnact} kJ/mol，两根 π 键换两根 σ 键），但未活化亲双烯体 ${dienophile.title} 缺少吸电子基、LUMO 能级过高，导致动力学能垒极大（ΔG‡ ≈ ${barrierUnact} kJ/mol），常温下无明显转化；实验上通常需升温至 ≥ 473 K（200 °C）并加压方可推进（且高温下 ${diene.title} 自二聚为 4-乙烯基环己烯是强竞争副反应）。`,
              deltaGKjMol: dgUnact,
              deltaGDaggerKjMol: barrierUnact,
              halfLifeLabel: '常温几乎停滞（需 ≥473 K 加压）',
            },
          };
        } else {
          const daProds = dieneNode && dpNode
            ? buildDielsAlderProducts(dieneNode.graph, dpNode.graph, diene.title, dienophile.title)
            : null;
          pathways.push({
            title: `高温未活化 Diels–Alder [4+2]（${diene.title} + ${dienophile.title}）`,
            reactionClass: 'diels_alder_cycloaddition',
            severity: 'info',
            confidenceTier: 'high',
            summary: `${diene.title} 与未活化亲双烯体 ${dienophile.title} 在高温（${Math.round(tempK)} K）下跨越协同 [4+2] 环加成能垒生成环己烯骨架（ΔrG ≈ ${dgUnact} kJ/mol，ΔG‡ ≈ ${barrierUnact} kJ/mol；注意：高温下 ${diene.title} 自身 [4+2] 二聚生成 4-乙烯基环己烯的能垒更低，通常需过量 ${dienophile.title} 与加压以抑制自二聚）。`,
            deltaGKjMol: dgUnact,
            kinetics: {
              reactionClass: 'diels_alder_cycloaddition',
              deltaGKjMol: dgUnact,
              deltaGDaggerKjMol: barrierUnact,
              tempK,
              halfLifeLabel: tempK >= 500 ? '小时级（高压加速）' : '数小时至数天（需加压）',
              kineticVerdict: 'needs_heating_or_catalyst',
            },
            ...(daProds ? { products: daProds } : {}),
          });
        }
      }
    }
  }

  // 10d) FMO-guided Michael 1,4-conjugate addition (α,β-unsaturated carbonyl + soft nucleophile)
  for (const enone of profiles) {
    if (!enone.hasEnoneDienophile) continue;
    for (const nu of profiles) {
      if (enone.id === nu.id || !nu.isSoftConjugateNucleophile) continue;
      const dg = -64;
      const kin = estimateKineticBarrierBep('michael_conjugate_addition', dg, tempK);
      const lumoAtom = enone.fmo?.topLumoAtomId;
      const lumoC2 = lumoAtom ? enone.fmo?.lumoCoeffsSq[lumoAtom] : null;
      const fmoHint = lumoAtom && lumoC2 ? `（LUMO 最大密度位点 #${lumoAtom}, c²=${lumoC2.toFixed(2)}，轨道控制 1,4-共轭加成）` : '';
      const enoneNode = nodes.find((n) => n.id === enone.id);
      const nuNode = nodes.find((n) => n.id === nu.id);
      const micProds = enoneNode && nuNode
        ? buildMichaelAdditionProducts(enoneNode.graph, nuNode.graph, enone.title, nu.title)
        : null;
      pathways.push({
        title: `Michael 1,4-共轭加成（${enone.title} + ${nu.title}）`,
        reactionClass: 'michael_conjugate_addition',
        severity: 'info',
        confidenceTier: 'high',
        summary: `软亲核试剂 ${nu.title} 受前线轨道控制优先进攻 α,β-不饱和受体 ${enone.title} 的 β-碳${fmoHint}（ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
        deltaGKjMol: dg,
        kinetics: kin,
        ...(micProds ? { products: micProds } : {}),
      });
    }
  }

  // 10e) 异氰酸酯亲核加成（R–N=C=O + 伯/仲胺 → 取代脲；+ 醇/酚 → 氨基甲酸酯）
  for (const iso of profiles) {
    const isoNode = nodes.find((n) => n.id === iso.id);
    if (!isoNode || !hasIsocyanateGroup(isoNode.graph)) continue;
    const candidates: Array<{
      nu: (typeof profiles)[number];
      res: NonNullable<ReturnType<typeof buildIsocyanateAdditionProducts>>;
    }> = [];
    for (const nu of profiles) {
      if (nu.id === iso.id) continue;
      const nuNode = nodes.find((n) => n.id === nu.id);
      if (!nuNode) continue;
      const res = buildIsocyanateAdditionProducts(isoNode.graph, nuNode.graph, iso.title, nu.title);
      if (res) candidates.push({ nu, res });
    }
    if (candidates.length === 0) continue;
    // 确定性排序：胺（生成脲）优先于醇/酚（生成氨基甲酸酯），同类型按分子式与标题稳定排序保证 A+B = B+A 对称
    candidates.sort((a, b) => {
      const pA = a.res.kind === 'urea' ? 0 : 1;
      const pB = b.res.kind === 'urea' ? 0 : 1;
      if (pA !== pB) return pA - pB;
      return `${a.nu.formula}|${a.nu.title}`.localeCompare(`${b.nu.formula}|${b.nu.title}`);
    });
    const best = candidates[0];
    const isUrea = best.res.kind === 'urea';
    const dg = isUrea ? -82 : -68;
    const kin = estimateKineticBarrierBep('isocyanate_addition', dg, tempK);
    pathways.push({
      title: isUrea
        ? `异氰酸酯亲核加成成脲（${iso.title} + ${best.nu.title}）`
        : `异氰酸酯亲核加成成氨基甲酸酯（${iso.title} + ${best.nu.title}）`,
      reactionClass: 'isocyanate_addition',
      severity: 'info',
      confidenceTier: 'high',
      summary: isUrea
        ? `${best.nu.title} 的胺氮孤对电子亲核进攻异氰酸酯 ${iso.title} 的缺电子 sp 羰基碳并经质子迁移生成取代脲（100% 原子经济性，ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`
        : `${best.nu.title} 的羟基氧亲核进攻异氰酸酯 ${iso.title} 的缺电子 sp 羰基碳并经质子迁移生成氨基甲酸酯（100% 原子经济性，ΔG ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
      deltaGKjMol: dg,
      kinetics: kin,
      products: best.res.products,
    });
  }

  // 10f) 酰胺 Vilsmeier 型亲电活化成盐（DMF + Tf₂O / POCl₃ / SOCl₂ / (COCl)₂ → [Me₂N=CH–OTf/Cl]⁺ + 离去阴离子）
  if (pathways.length === 0) {
    const dmfProf = profiles.find(
      (p) =>
        p.formula === 'C3H7NO' &&
        /dmf|二甲基甲酰胺|dimethylformamide/i.test(p.title)
    );
    const vilsElec = profiles.find(
      (p) =>
        p.id !== dmfProf?.id &&
        (p.formula === 'C2F6O5S2' ||
          p.formula === 'Cl3OP' ||
          p.formula === 'Cl2OS' ||
          p.formula === 'C2Cl2O2')
    );
    if (dmfProf && vilsElec) {
      const vilsRes = buildVilsmeierAmideActivationProducts(vilsElec.formula);
      if (vilsRes) {
        const kin = estimateKineticBarrierBep('acyl_substitution', vilsRes.deltaGKjMol, tempK);
        pathways.push({
          title: vilsRes.title,
          reactionClass: 'acyl_substitution',
          severity: 'warning',
          confidenceTier: 'high',
          summary: `${vilsRes.summary}（ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）`,
          deltaGKjMol: vilsRes.deltaGKjMol,
          kinetics: kin,
          products: vilsRes.products,
        });
        warnings.push(vilsRes.safetyWarning);
      }
    }
  }

  // 10.5) SEAr 芳环亲电磺化（活化芳环如甲苯/二甲苯/苯甲醚/苯酚 + 浓硫酸 H2SO4，或高温 >= 353 K 苯 + 浓硫酸）
  if (pathways.length === 0) {
    const h2so4Prof = profiles.find((p) => p.formula === 'H2O4S' || p.formula === 'H2SO4');
    if (h2so4Prof) {
      for (const arProf of profiles) {
        if (arProf.id === h2so4Prof.id) continue;
        if (!arProf.hasAromaticRing) continue;
        // 未取代苯在常温 298 K 与普通浓硫酸反应极慢，需加热 >= 353 K；活化芳环（如甲苯 C7H8、苯酚、苯甲醚等）在 298 K 即可发生 SEAr 磺化
        const isPlainBenzene = arProf.formula === 'C6H6';
        if (isPlainBenzene && tempK < 353) continue;
        const arNode = nodes.find((n) => n.id === arProf.id);
        const acNode = nodes.find((n) => n.id === h2so4Prof.id);
        if (!arNode || !acNode) continue;
        const sulfProds = buildAromaticSulfonationProducts(arNode.graph, arProf.title, acNode.graph);
        if (sulfProds && sulfProds.length >= 2) {
          const kin = estimateKineticBarrierBep('aromatic_sulfonation', -18, tempK);
          pathways.push({
            title: `芳环亲电磺化 SEAr（${arProf.title} + ${h2so4Prof.title}）`,
            reactionClass: 'aromatic_sulfonation',
            severity: 'info',
            confidenceTier: 'high',
            summary: `${arProf.title} 受给电子基活化，在 ${Math.round(tempK)} K 下与浓硫酸发生亲电芳香取代（SEAr）生成对位为主（兼有邻位异构体）的芳磺酸与水（过量浓硫酸质子化副产物 H₂O 生成 H₃O⁺ + HSO₄⁻ 持续推动平衡右移；ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}）。`,
            deltaGKjMol: -18,
            kinetics: kin,
            products: sulfProds,
          });
          break;
        }
      }
    }
  }

  // 10.6) SEAr 芳环亲电卤代（ArH + Br2/Cl2，需路易斯酸催化剂 FeBr3/FeCl3/AlCl3/AlBr3/ZnCl2/CuBr2 或金属前催化剂 Fe/Al/Zn/Cu 原位活化）
  const hasInSituPrecatSear =
    profiles.some((p) => p.hasAromaticRing) &&
    profiles.some((p) => p.formula === 'Br2' || p.formula === 'Cl2') &&
    profiles.some((p) => p.formula === 'Fe' || p.formula === 'Al' || p.formula === 'Zn' || p.formula === 'Cu');
  if (pathways.length === 0 || hasInSituPrecatSear) {
    const halProf = profiles.find((p) => p.formula === 'Br2' || p.formula === 'Cl2');
    if (halProf) {
      const catLower = (catalyst || '').toLowerCase();
      const lewisCatProf = profiles.find((p) => {
        if (p.id === halProf.id) return false;
        const f = p.formula;
        return (
          f === 'Br3Fe' ||
          f === 'FeBr3' ||
          f === 'Cl3Fe' ||
          f === 'FeCl3' ||
          f === 'AlCl3' ||
          f === 'Cl3Al' ||
          f === 'AlBr3' ||
          f === 'Br3Al' ||
          f === 'Fe' ||
          f === 'Al' ||
          f === 'Zn' ||
          f === 'Cu' ||
          f === 'Cl2Zn' ||
          f === 'ZnCl2' ||
          f === 'Br2Zn' ||
          f === 'ZnBr2' ||
          f === 'Cl2Cu' ||
          f === 'CuCl2' ||
          f === 'Br2Cu' ||
          f === 'CuBr2' ||
          f === 'I2'
        );
      });
      const hasExternalLewisCat =
        /(?:fe_cat|febr3|fecl3|alcl3|albr3|zncl2|znbr2|cubr2|cucl2|lewis|铁|三溴化铁|三氯化铁|三氯化铝|氯化锌|溴化铜)/.test(catLower);
      const hasLewisAcid = Boolean(lewisCatProf) || hasExternalLewisCat;

      for (const arProf of profiles) {
        if (arProf.id === halProf.id || arProf.id === lewisCatProf?.id) continue;
        if (!arProf.hasAromaticRing) continue;
        const arNode = nodes.find((n) => n.id === arProf.id);
        const halNode = nodes.find((n) => n.id === halProf.id);
        if (!arNode || !halNode) continue;

        // 无路易斯酸催化时，仅强活化芳环（酚羟基/苯胺）可自发亲电卤代；普通苯/甲苯保持惰性
        const isStronglyActivated = arProf.acylNucleophileStrength === 'phenol_aniline';
        if (!hasLewisAcid && !isStronglyActivated) continue;

        const isCl2 = halProf.formula === 'Cl2';
        const halSym = isCl2 ? 'Cl' : 'Br';
        const halZ = isCl2 ? 17 : 35;
        const isElementalPrecat = Boolean(
          lewisCatProf &&
            (lewisCatProf.formula === 'Fe' ||
              lewisCatProf.formula === 'Al' ||
              lewisCatProf.formula === 'Zn' ||
              lewisCatProf.formula === 'Cu')
        );
        const metalSym =
          lewisCatProf?.formula === 'Al'
            ? 'Al'
            : lewisCatProf?.formula === 'Zn'
              ? 'Zn'
              : lewisCatProf?.formula === 'Cu'
                ? 'Cu'
                : 'Fe';
        const metalZ =
          metalSym === 'Al' ? 13 : metalSym === 'Zn' ? 30 : metalSym === 'Cu' ? 29 : 26;
        const metalValence = metalSym === 'Zn' || metalSym === 'Cu' ? 2 : 3;
        const activePrecatFormula = `${metalSym}${halSym}${metalValence === 2 ? '₂' : '₃'}`;
        const activePrecatTitleZh =
          metalSym === 'Al'
            ? isCl2 ? '三氯化铝' : '三溴化铝'
            : metalSym === 'Zn'
              ? isCl2 ? '氯化锌' : '溴化锌'
              : metalSym === 'Cu'
                ? isCl2 ? '氯化铜' : '溴化铜'
                : isCl2 ? '三氯化铁' : '三溴化铁';

        const rawCatTitle = isElementalPrecat
          ? activePrecatFormula
          : lewisCatProf?.title || (hasExternalLewisCat ? catalyst : undefined);
        const catTitle = rawCatTitle
          ? rawCatTitle
              .replace(/\bfe_cat\b/gi, isCl2 ? 'FeCl₃' : 'FeBr₃')
              .replace(/\balcl3\b/gi, 'AlCl₃')
              .replace(/\bzncl2\b/gi, 'ZnCl₂')
          : undefined;
        const catFormula = catTitle
          ? catTitle
              .replace(/三溴化铁/g, 'FeBr₃')
              .replace(/三氯化铁/g, 'FeCl₃')
              .replace(/三氯化铝/g, 'AlCl₃')
              .replace(/三溴化铝/g, 'AlBr₃')
              .replace(/氯化锌/g, 'ZnCl₂')
              .replace(/溴化锌/g, 'ZnBr₂')
              .replace(/氯化铜/g, 'CuCl₂')
              .replace(/溴化铜/g, 'CuBr₂')
          : undefined;
        const halProds = buildAromaticHalogenationProducts(arNode.graph, arProf.title, halNode.graph, catFormula);
        if (halProds && halProds.length >= 2) {
          const dg = isCl2 ? -115 : -44;
          const kin = estimateKineticBarrierBep('aromatic_halogenation', dg, tempK);
          const isHalogenMismatch =
            !isElementalPrecat &&
            ((!isCl2 && (lewisCatProf?.formula === 'Cl3Fe' || lewisCatProf?.formula === 'FeCl3' || /fecl3|三氯化铁|alcl3|三氯化铝/i.test(catTitle || ''))) ||
              (isCl2 && (lewisCatProf?.formula === 'Br3Fe' || lewisCatProf?.formula === 'FeBr3' || /febr3|三溴化铁|albr3|三溴化铝/i.test(catTitle || ''))));
          const mismatchNote = isHalogenMismatch
            ? isCl2
              ? '；注意：用含溴路易斯酸催化氯代易发生卤素交换生成少量溴代副产物，常规优先选用 FeCl₃ / AlCl₃'
              : '；注意：用 FeCl₃ 催化 Br₂ 溴代易发生卤素交换产生少量氯苯副产物，标准实验优先配套 FeBr₃（或铁屑原位转化为 FeBr₃）'
            : '';
          const neatOpNote =
            solvent === 'neat'
              ? '；操作提示：无溶剂 1:1 直接混合放热明显且易生成二卤代苯副产物，建议滴加液溴并采用微过量芳烃或惰性溶剂（如 DCM）控温'
              : '';
          const precatGraph: ChemGraph | undefined = isElementalPrecat
            ? analyzeGraphLocal(
                {
                  id: `precat-${metalSym.toLowerCase()}${halSym.toLowerCase()}${metalValence}`,
                  revision: 1,
                  atoms:
                    metalValence === 2
                      ? [
                          { id: 1, atomic_num: metalZ, formal_charge: 0, radical_electrons: 0, pos_2d: [0, 0], pos_3d: null, implicit_h: 0, lone_pairs: 0 },
                          { id: 2, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, pos_2d: [-1.25, 0], pos_3d: null, implicit_h: 0, lone_pairs: 3 },
                          { id: 3, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, pos_2d: [1.25, 0], pos_3d: null, implicit_h: 0, lone_pairs: 3 },
                        ]
                      : [
                          { id: 1, atomic_num: metalZ, formal_charge: 0, radical_electrons: 0, pos_2d: [0, 0], pos_3d: null, implicit_h: 0, lone_pairs: 0 },
                          { id: 2, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, pos_2d: [0, 1.2], pos_3d: null, implicit_h: 0, lone_pairs: 3 },
                          { id: 3, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, pos_2d: [-1.04, -0.6], pos_3d: null, implicit_h: 0, lone_pairs: 3 },
                          { id: 4, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, pos_2d: [1.04, -0.6], pos_3d: null, implicit_h: 0, lone_pairs: 3 },
                        ],
                  bonds:
                    metalValence === 2
                      ? [
                          { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
                          { id: 2, from: 1, to: 3, order: 1, stereo: 'None' },
                        ]
                      : [
                          { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
                          { id: 2, from: 1, to: 3, order: 1, stereo: 'None' },
                          { id: 3, from: 1, to: 4, order: 1, stereo: 'None' },
                        ],
                  overlays: {
                    partial_charges: [],
                    charge_source: 'GasteigerL1',
                    fukui_nucleophilic: null,
                    fukui_electrophilic: null,
                    hbd_atoms: [],
                    hba_atoms: [],
                    diagnostics: [],
                  },
                },
                false
              ).graph
            : undefined;
          const precatReactantCoeffs: [number, number] = metalValence === 2 ? [1, 1] : [2, 3];
          const precatProductCoeff = metalValence === 2 ? 1 : 2;
          const precatEqStr =
            metalValence === 2
              ? `${metalSym} + ${halSym}₂ → ${activePrecatFormula}`
              : `2 ${metalSym} + 3 ${halSym}₂ → 2 ${activePrecatFormula}`;
          pathways.push({
            title: isElementalPrecat
              ? `芳环亲电${isCl2 ? '氯' : '溴'}代 SEAr（${arProf.title} + ${halProf.title} —[${activePrecatFormula} 原位催化]→）`
              : catTitle
                ? `芳环亲电${isCl2 ? '氯' : '溴'}代 SEAr（${arProf.title} + ${halProf.title} —[${catTitle}]→）`
                : `活化芳环亲电${isCl2 ? '氯' : '溴'}代 SEAr（${arProf.title} + ${halProf.title}）`,
            reactionClass: 'aromatic_halogenation',
            severity: 'info',
            confidenceTier: 'high',
            summary: isElementalPrecat
              ? `${lewisCatProf!.title}与${halProf.title}先原位反应生成真正路易斯酸催化剂 ${activePrecatFormula}（${precatEqStr}），再由 ${activePrecatFormula} 极化${halProf.title}形成极化配合物 ${halSym}δ⁺–${halSym}δ⁻–${activePrecatFormula}（非游离 ${halSym}⁺），由${arProf.title}的芳环 π 电子直接进攻其端基亲电卤原子发生亲电芳香取代（SEAr），生成${halProds[0].title}与 ${isCl2 ? 'HCl' : 'HBr'}（ΔG° ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}${neatOpNote}）。`
              : `${catFormula ? `路易斯酸催化剂 ${catTitle} 极化 ${halProf.title} 形成极化配合物 ${halSym}δ⁺–${halSym}δ⁻–${catFormula}（非游离 ${halSym}⁺），由 ${arProf.title} 的芳环 π 电子直接进攻其端基亲电卤原子发生亲电芳香取代（SEAr）` : `${arProf.title} 强给电子基活化芳环，直接与 ${halProf.title} 发生亲电芳香取代（SEAr）`}，生成${halProds[0].title}与 ${isCl2 ? 'HCl' : 'HBr'}（ΔG° ≈ ${dg} kJ/mol，ΔG‡ ≈ ${kin.deltaGDaggerKjMol} kJ/mol，${kin.halfLifeLabel}；催化剂反应前后不消耗${mismatchNote}${neatOpNote}）。`,
            deltaGKjMol: dg,
            kinetics: kin,
            participatingNodeIds: [arProf.id, halProf.id],
            ...(!isElementalPrecat && lewisCatProf ? { catalystIds: [lewisCatProf.id] } : {}),
            ...(isElementalPrecat && lewisCatProf && precatGraph
              ? {
                  precatalystStep: {
                    title: '金属卤化',
                    stepLabel: '步骤 1：金属卤化',
                    reagentsText: precatEqStr,
                    reactantNodeIds: [lewisCatProf.id, halProf.id],
                    reactantCoeffs: precatReactantCoeffs,
                    product: {
                      title: activePrecatTitleZh,
                      coeff: precatProductCoeff,
                      graph: precatGraph,
                      notes: `由${lewisCatProf.title}与${halProf.title}原位反应生成的真正路易斯酸催化剂（${activePrecatFormula}），直接催化下游芳环亲电${isCl2 ? '氯' : '溴'}代`,
                      isByproduct: false,
                    },
                    productCoeff: precatProductCoeff,
                  },
                }
              : {}),
            products: halProds,
          });
          break;
        }
      }
    }
  }

  // 11) Solvent & Kinetic Gate / Competing Side-Reaction warnings (v0.8.0)
  const hasStrongOx = profiles.some((p) => (p.oxidantE0V ?? 0) >= 0.9 && !p.isDioxygen);
  if (hasStrongOx && (solventIsEther || profiles.some((p) => p.isEtherSolvent))) {
    warnings.push('高危溶剂冲突：强氧化剂与醚类溶剂（THF/乙醚）共存存在剧烈氧化开环与过氧化失控风险。');
  }
  if (profiles.some((p) => p.isStrongHydride) && (protics.length > 0 || solventIsProtic)) {
    warnings.push('高危淬灭冲突：强氢负离子还原剂（LiAlH₄/NaH）与水/质子试剂剧烈放热析出 H₂。');
  }

  // v0.8.0 动力学门控与竞争副反应预警
  const formulaList = profiles.map((p) => p.formula);
  const titleConcat = profiles.map((p) => p.title.toLowerCase()).join(' ');
  const hasHNO3 = formulaList.includes('HNO3') || /硝酸/.test(titleConcat);
  const hasH2SO4 = formulaList.includes('H2O4S') || formulaList.includes('H2SO4') || /硫酸/.test(titleConcat);
  const hasDeactivatedArene = profiles.some(
    (p) => p.hasAromaticRing && /蒽醌|硝基苯|苯甲酸|苯甲醛|anthraquinone|nitrobenzene/i.test(p.title)
  );
  if (hasHNO3 && hasDeactivatedArene && !hasH2SO4 && tempK < 340) {
    warnings.push(
      '动力学受阻：钝化芳环（如蒽醌/硝基苯）与浓硝酸在室温且缺少浓硫酸混酸活化（难以原位生成 NO₂⁺）时活化能垒极高（ΔG‡ > 125 kJ/mol），常温不发生显著硝化。'
    );
  }
  const hasKSCN = formulaList.includes('CKNS') || formulaList.includes('CNNaS') || /硫氰酸钾|硫氰酸钠|kscn|nascan/i.test(titleConcat);
  if (hasKSCN && hasH2SO4 && solvent === 'neat') {
    warnings.push(
      '竞争分解与剧毒尾气预警：无溶剂浓硫酸与硫氰酸盐直接混合会剧烈放热，伴生 COS↑ / HCN↑ / SO₂↑ 剧毒气体及硫氰酸聚合沉淀，严禁敞口混合。'
    );
  }
  const hasDMSO = formulaList.includes('C2H6OS') || /dmso|二甲基亚砜/i.test(titleConcat);
  if (hasDMSO && hasH2SO4 && tempK >= 353) {
    warnings.push(
      '热失控预警：高温（≥ 353 K）下 DMSO 与浓硫酸易触发 Pummerer 重排与自催化放热失控分解（析出 Me₂S / SO₂ / 甲醛）。'
    );
  }
  const hasPerchlorate = formulaList.includes('ClHO4') || formulaList.includes('HClO4') || /高氯酸/.test(titleConcat);
  if (hasPerchlorate && tempK <= 320) {
    warnings.push(
      '动力学惰性提示：高氯酸/高氯酸根 (ClO₄⁻) 在常温（298 K）下高度动力学惰性，不会自发歧化或放出 O₂↑。'
    );
  }
  const solidOxideSet = new Set(['K2O', 'Al2O3', 'CaO', 'SiO2', 'O2Si', 'Fe2O3', 'Fe3O4', 'MgO', 'B2O3']);
  const solidOxideCount = formulaList.filter((f) => solidOxideSet.has(f)).length;
  if (solidOxideCount >= 2 && solvent === 'neat' && tempK < 800) {
    warnings.push(
      `固-固扩散受限：晶态无机氧化物在 ${Math.round(tempK)} K 无溶剂条件下受限于晶格离子扩散（ΔG‡ ≥ 125 kJ/mol），需高温煅烧（> 900 K）或熔盐介质方能显著反应。`
    );
  }

  // ReactionContext 条件权重注入（当量 / 高温热力学 / 紫外光照）
  if (pathways.length > 0) {
    if (equiv >= 2.0) {
      for (const pw of pathways) {
        if (['carbonyl_reduction', 'carbonyl_addition', 'acyl_substitution'].includes(pw.reactionClass)) {
          pw.summary += `（当前设定过量当量 ${equiv.toFixed(1)} equiv，有利于多步完全取代/深度还原并推动平衡右移）`;
        }
      }
    }
    if (tempK >= 373) {
      for (const pw of pathways) {
        if (['sn2_nucleophilic', 'carbonyl_addition', 'acyl_substitution'].includes(pw.reactionClass)) {
          pw.summary += `（高温 ${Math.round(tempK)} K 条件下热力学消除/脱水缩聚副路径占比上升）`;
        }
      }
    }
    const photonE = rawWaveNm ? Math.round(119627 / rawWaveNm) : null;
    const waveTag = rawWaveNm ? `${rawWaveNm} nm，E ≈ ${photonE} kJ/mol` : '';
    if (lightMode === 'ir') {
      warnings.push(
        `已设定红外光照 IR（${waveTag || '>700 nm'}）：光子能量低于常见共价键解离与电子跃迁阈值，主要贡献振动加热/光热效应而非电子激发态。`
      );
    } else if (lightMode === 'vis') {
      warnings.push(
        `已开启可见光 Vis（${waveTag || '400–700 nm，~170–300 kJ/mol'}）：适合光氧化还原催化（Photoredox）与 Cl₂/Br₂ 均裂引发；基态 ΔG 不含光子非平衡驱动力（可按 Rehm–Weller E* 估算激发态氧化还原）。`
      );
    } else if (lightMode === 'uva') {
      warnings.push(
        `已开启近紫外 UVA（${waveTag || '315–400 nm，~300–380 kJ/mol'}）：可驱动羰基 n→π*（Norrish / Paternò–Büchi）、敏化光环化与自由基卤代；基态 ΔG 不含光子非平衡驱动力。`
      );
    } else if (lightMode === 'uvb') {
      warnings.push(
        `已开启中紫外 UVB（${waveTag || '280–315 nm，~380–427 kJ/mol'}）：可驱动共轭芳烃/烯酮 π→π* 激发、光致重排与自由基均裂；基态 ΔG 与 xTB 仅反映电子基态。`
      );
    } else if (lightMode === 'uvc') {
      warnings.push(
        `已开启深紫外 UVC（${waveTag || '<280 nm，~430–500 kJ/mol'}）：可驱动孤立烯烃 π→π* [2+2] 环加成、强 C–X 键均裂与过氧化物光解；基态 ΔG 与 xTB 仅反映电子基态，定量激发态能垒需外部 TD-DFT。`
      );
    }
  }

  let curvedArrowSuggestions = proposeCurvedArrowsLocal(nodes, 3);
  if (pathways[0]?.reactionClass === 'hydride_quench' && strongHydrides.length > 0) {
    const hydNode = nodes.find((n) => n.id === strongHydrides[0].id);
    const protNode = protics.length > 0 ? nodes.find((n) => n.id === protics[0].id) : undefined;
    if (hydNode && protNode) {
      const hydCenter = hydNode.graph.atoms.find((a) => a.atomic_num === 13 || a.atomic_num === 5) ?? hydNode.graph.atoms[0];
      const protMap = new Map(protNode.graph.atoms.map((a) => [a.id, a]));
      const hasProtoH = (aid: number, impH: number) =>
        impH > 0 ||
        protNode.graph.bonds.some(
          (b) =>
            (b.from === aid && protMap.get(b.to)?.atomic_num === 1) ||
            (b.to === aid && protMap.get(b.from)?.atomic_num === 1)
        );
      const protO =
        protNode.graph.atoms.find(
          (a) =>
            (a.atomic_num === 8 || a.atomic_num === 16) &&
            a.formal_charge === 0 &&
            hasProtoH(a.id, a.implicit_h || 0)
        ) ?? protNode.graph.atoms[0];
      if (hydCenter && protO) {
        const quenchArrow: CurvedArrowSuggestionLocal = {
          fromTitle: hydNode.title,
          fromAtomId: hydCenter.id,
          toTitle: protNode.title,
          toAtomId: protO.id,
          arrowKind: 'proton_transfer',
          score: 0.98,
          atomConserved: true,
          rationale: `${hydNode.title} H⁻(${atomSymLabel(hydNode.graph, hydCenter.id)}–H) (强氢负离子亲核质子受体) → ${protNode.title} H(${atomSymLabel(protNode.graph, protO.id)}–H) (活泼酸性质子，瞬时夺质子析出 H₂↑)`,
        };
        curvedArrowSuggestions = [
          quenchArrow,
          ...curvedArrowSuggestions.filter((a) => a.arrowKind !== 'proton_transfer').slice(0, 2),
        ];
      }
    }
  }
  const confidenceTier: MixtureReactivityLocalReport['confidenceTier'] =
    pathways.length === 1 && warnings.length === 0
      ? 'high'
      : pathways.length > 0
        ? 'competing'
        : 'out_of_domain';

  return {
    confidenceTier,
    profiles,
    pathways,
    curvedArrowSuggestions,
    warnings,
    recommendedSolvent,
  };
}

const ANHYDROUS_APROTIC_SOLVENTS = new Set<SandboxSolvent>([
  'anhydrous_thf',
  'dcm',
  'ccl4',
  'toluene',
  'acetonitrile',
  'dmso',
  'neat',
]);
const AQUEOUS_HYDROXIDE_BYPRODUCTS = new Set(['Al(OH)3', 'KOH', 'NaOH', 'LiOH', 'Mn(OH)2']);

function isAnhydrousAproticContext(reactantGraphs: ChemGraph[], solvent?: SandboxSolvent): boolean {
  if (!solvent || !ANHYDROUS_APROTIC_SOLVENTS.has(solvent)) return false;
  return !reactantGraphs.some((g) => computeSummary(g).formula === 'H2O');
}

/**
 * Layer 1 副产物自动配平器：
 * 当 ReactionT5 输出合法主产物（不含超额原子）但省略小分子副产物时，
 * 尝试用 1–2 种常见小分子副产物（最多各 3 分子）精确配平残余原子差。
 */
export function autoCompleteSmallByproducts(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  reactantCoeffs?: number[],
  opts?: { allowH2?: boolean; tempK?: number; solvent?: SandboxSolvent }
): {
  balanced: boolean;
  byproducts: Array<{ spec: SmallByproductSpec; coeff: number }>;
  byproductsText: string;
  extraBondSumKj: number;
  extraGasMoles: number;
  unreactedReactantDetected?: boolean;
  unreactedFormula?: string;
} {
  const countMap = (graphs: ChemGraph[], coeffs?: number[]) => {
    const m = new Map<number, number>();
    graphs.forEach((g, idx) => {
      const c = coeffs?.[idx] ?? 1;
      for (const a of g.atoms) {
        m.set(a.atomic_num, (m.get(a.atomic_num) ?? 0) + c);
        if (a.implicit_h > 0) m.set(1, (m.get(1) ?? 0) + a.implicit_h * c);
      }
    });
    return m;
  };

  const rMap = countMap(reactantGraphs, reactantCoeffs);
  const pMap = countMap([candidateGraph], [1]);
  const diff = new Map<number, number>();
  const allZ = new Set([...rMap.keys(), ...pMap.keys()]);
  for (const z of allZ) {
    const d = (rMap.get(z) ?? 0) - (pMap.get(z) ?? 0);
    if (d < 0) {
      return { balanced: false, byproducts: [], byproductsText: '', extraBondSumKj: 0, extraGasMoles: 0 };
    }
    if (d > 0) diff.set(z, d);
  }
  if (diff.size === 0) {
    return { balanced: true, byproducts: [], byproductsText: '', extraBondSumKj: 0, extraGasMoles: 0 };
  }

  // 未反应底物优先匹配守卫：若剩余原子差恰好等于某一输入反应物（或其整数倍）的完整分子式，
  // 说明候选产物仅消耗了另一组分（如苯酚异构化而乙酸酐未反应），禁止把完整未反应物拆解成碎片硬凑配平
  if (reactantGraphs.length >= 2) {
    const formatMapFormula = (m: Map<number, number>): string => {
      const order = [6, 1, 7, 8, 9, 15, 16, 17, 35, 53, 3, 11, 13, 19, 25, 45];
      const keys = [...m.keys()].sort((a, b) => (order.indexOf(a) === -1 ? 999 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 999 : order.indexOf(b)));
      return keys.map((z) => `${elementByNum(z).symbol}${m.get(z)! > 1 ? m.get(z) : ''}`).join('');
    };
    for (let idx = 0; idx < reactantGraphs.length; idx++) {
      const g = reactantGraphs[idx];
      const heavyCnt = g.atoms.filter((a) => a.atomic_num !== 1).length;
      if (heavyCnt < 2) continue;
      const singleMap = countMap([g], [1]);
      if (singleMap.size !== diff.size) continue;
      const maxK = Math.max(1, Math.round(reactantCoeffs?.[idx] ?? 1));
      for (let k = 1; k <= maxK; k++) {
        let exact = true;
        for (const [z, cnt] of singleMap.entries()) {
          if (diff.get(z) !== cnt * k) {
            exact = false;
            break;
          }
        }
        if (exact) {
          return {
            balanced: false,
            byproducts: [],
            byproductsText: '',
            extraBondSumKj: 0,
            extraGasMoles: 0,
            unreactedReactantDetected: true,
            unreactedFormula: formatMapFormula(diff),
          };
        }
      }
    }
  }

  // 动态离去基团基库：从反应物图拓扑自动提取酯/酸酐/磺酸酯切分产生的有机离去基团（如 R'OH、R'COOH），并生成可落盘 SMILES
  const dynamicBasis: SmallByproductSpec[] = [];
  const zToSmilesSym: Record<number, string> = {
    1: 'H', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 15: 'P', 16: 'S', 17: 'Cl', 35: 'Br', 53: 'I',
  };
  const serializeSubtreeToSmiles = (
    g: ChemGraph,
    rootId: number,
    allowedIds: Set<number>
  ): string => {
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, Array<{ to: number; order: number }>>();
    for (const id of allowedIds) adj.set(id, []);
    for (const b of g.bonds) {
      if (allowedIds.has(b.from) && allowedIds.has(b.to)) {
        adj.get(b.from)!.push({ to: b.to, order: b.order });
        adj.get(b.to)!.push({ to: b.from, order: b.order });
      }
    }
    const visited = new Set<number>();
    const ringNums = new Map<string, number>();
    let nextRing = 1;
    const edgeKey = (u: number, v: number) => (u < v ? `${u}-${v}` : `${v}-${u}`);
    const dfs = (u: number, parent: number): string => {
      visited.add(u);
      const atom = amap.get(u);
      if (!atom || atom.atomic_num === 1) return '';
      const sym = zToSmilesSym[atom.atomic_num] ?? `[#${atom.atomic_num}]`;
      const branches: string[] = [];
      let ringSuffix = '';
      for (const e of adj.get(u) ?? []) {
        if (e.to === parent) continue;
        const nb = amap.get(e.to);
        if (!nb || nb.atomic_num === 1) continue;
        const bSym = e.order === 2 ? '=' : e.order === 3 ? '#' : '';
        if (visited.has(e.to)) {
          const k = edgeKey(u, e.to);
          if (!ringNums.has(k)) {
            ringNums.set(k, nextRing++);
          }
          ringSuffix += `${bSym}${ringNums.get(k)}`;
        } else {
          const childStr = dfs(e.to, u);
          if (childStr) branches.push(`${bSym}${childStr}`);
        }
      }
      if (branches.length === 0) return `${sym}${ringSuffix}`;
      if (branches.length === 1) return `${sym}${ringSuffix}${branches[0]}`;
      const last = branches.pop()!;
      return `${sym}${ringSuffix}${branches.map((b) => `(${b})`).join('')}${last}`;
    };
    return dfs(rootId, -1);
  };

  const collectSubtreeAtoms = (
    g: ChemGraph,
    startId: number,
    blockedId: number
  ): { counts: Record<number, number>; smiles: string } | null => {
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, number[]>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push(b.to);
      adj.get(b.to)?.push(b.from);
    }
    const visited = new Set<number>([blockedId]);
    const subIds = new Set<number>();
    const queue = [startId];
    const counts: Record<number, number> = {};
    let heavy = 0;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      subIds.add(cur);
      const atom = amap.get(cur);
      if (!atom) continue;
      if (atom.atomic_num !== 1) heavy++;
      counts[atom.atomic_num] = (counts[atom.atomic_num] ?? 0) + 1;
      if (atom.implicit_h > 0) counts[1] = (counts[1] ?? 0) + atom.implicit_h;
      for (const nb of adj.get(cur) ?? []) {
        if (nb === blockedId && cur !== startId) return null; // 环内断裂不视为简单离去基团
        if (!visited.has(nb)) queue.push(nb);
      }
    }
    if (heavy === 0 || heavy >= g.atoms.filter((a) => a.atomic_num !== 1).length) return null;
    // 补 1 个质子成闭壳层中性离去分子（如 -OR -> HOR, -OC(=O)R -> HOOC-R）
    counts[1] = (counts[1] ?? 0) + 1;
    const smiles = serializeSubtreeToSmiles(g, startId, subIds);
    return { counts, smiles };
  };

  for (const g of reactantGraphs) {
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, Array<{ to: number; order: number }>>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push({ to: b.to, order: b.order });
      adj.get(b.to)?.push({ to: b.from, order: b.order });
    }
    for (const a of g.atoms) {
      if (a.atomic_num === 6) {
        const hasDoubleO = (adj.get(a.id) ?? []).some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
        if (!hasDoubleO) continue;
        // 酰基 C(=O)-X 单键（酯 -OR、酸酐 -OC(=O)R、酰胺 -NR2、硫酯 -SR）
        for (const e of adj.get(a.id) ?? []) {
          if (e.order !== 1) continue;
          const nb = amap.get(e.to);
          if (!nb || ![7, 8, 16].includes(nb.atomic_num)) continue;
          const subRes = collectSubtreeAtoms(g, nb.id, a.id);
          if (subRes) {
            const sub = subRes.counts;
            const cCnt = sub[6] ?? 0;
            const hCnt = sub[1] ?? 0;
            const oCnt = sub[8] ?? 0;
            const nCnt = sub[7] ?? 0;
            const sCnt = sub[16] ?? 0;
            const formula = `${cCnt ? `C${cCnt > 1 ? cCnt : ''}` : ''}${hCnt ? `H${hCnt > 1 ? hCnt : ''}` : ''}${nCnt ? `N${nCnt > 1 ? nCnt : ''}` : ''}${oCnt ? `O${oCnt > 1 ? oCnt : ''}` : ''}${sCnt ? `S${sCnt > 1 ? sCnt : ''}` : ''}`;
            if (formula) {
              dynamicBasis.push({
                formula: `${formula}(离去基)`,
                smiles: subRes.smiles,
                atoms: sub,
                bondSumKj: Math.max(800, Object.values(sub).reduce((acc, v) => acc + v * 360, 0)),
                isGas: false,
              });
            }
          }
        }
      }
    }
  }

  // 检查反应物是否真实含羧基(-COOH)/碳酸(氢)根，无此基团时禁止强行凑出 CO2 副产物（防止烷烃+酸酐等荒谬脱氧重排）
  const hasDecarboxylationPrecursor = reactantGraphs.some((g) => {
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, Array<{ to: number; order: number }>>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push({ to: b.to, order: b.order });
      adj.get(b.to)?.push({ to: b.from, order: b.order });
    }
    return g.atoms.some((a) => {
      if (a.atomic_num !== 6) return false;
      const nbs = adj.get(a.id) ?? [];
      const hasDblO = nbs.some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
      if (!hasDblO) return false;
      const singleO = nbs.filter((e) => e.order === 1 && amap.get(e.to)?.atomic_num === 8);
      // -COOH (带 H 的羟基氧) 或碳酸酯/碳酸根/碳酸氢根（2 个单键氧）
      return singleO.length >= 2 || singleO.some((e) => {
        const oAtom = amap.get(e.to)!;
        const oHasH = (oAtom.implicit_h || 0) > 0 || (adj.get(oAtom.id) ?? []).some((oe) => amap.get(oe.to)?.atomic_num === 1);
        return oHasH || oAtom.formal_charge < 0;
      });
    });
  });

  // 酸碱共存禁令：若反应物或主产物中含强酸（H2SO4、磺酸 -SO3H、游离 HCl/HBr/HI/HNO3），
  // 严禁把强碱 NaOH / KOH / LiOH / NH3 当作合法稳定副产物；同理强碱体系禁止产出游离强酸。
  const isStrongAcidGraph = (g: ChemGraph): boolean => {
    const heavy = g.atoms.filter((a) => a.atomic_num !== 1);
    if (heavy.length === 1 && [9, 17, 35, 53].includes(heavy[0].atomic_num) && (heavy[0].formal_charge ?? 0) === 0) {
      return true; // HCl / HBr / HI / HF
    }
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, Array<{ to: number; order: number }>>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push({ to: b.to, order: b.order });
      adj.get(b.to)?.push({ to: b.from, order: b.order });
    }
    // 含 S(=O)2-OH（硫酸 / 磺酸）
    return g.atoms.some((a) => {
      if (a.atomic_num !== 16) return false;
      const nbs = adj.get(a.id) ?? [];
      const dblO = nbs.filter((e) => e.order >= 2 && amap.get(e.to)?.atomic_num === 8).length;
      const hasOh = nbs.some((e) => {
        const o = amap.get(e.to);
        return e.order === 1 && o?.atomic_num === 8 && ((o.implicit_h || 0) > 0 || (adj.get(o.id) ?? []).some((oe) => amap.get(oe.to)?.atomic_num === 1));
      });
      return dblO >= 2 && hasOh;
    });
  };
  const systemHasStrongAcid = [...reactantGraphs, candidateGraph].some(isStrongAcidGraph);
  const STRONG_BASE_BYPRODUCTS = new Set(['NaOH', 'KOH', 'LiOH', 'NH3']);

  // 收紧 H2 作为自动配平副产物的触发条件：
  // 仅当反应物含金属氢化物（Al-H/B-H/NaH/LiH/KH/CaH2）、活泼零价金属（Li/Na/K/Ca/Mg/Al/Zn/Fe）或高温脱氢条件（>= 573 K）时，
  // 才允许用 + H2 配平缺失的氢原子，杜绝芳环+浓硫酸等室温体系被误补 + H2 制造假阳性。
  const ACTIVE_METAL_Z = new Set([3, 11, 12, 13, 19, 20, 26, 30]);
  const hasHydrideOrActiveMetal = reactantGraphs.some((g) => {
    // 活泼金属单质（零价）
    if (g.atoms.length === 1 && ACTIVE_METAL_Z.has(g.atoms[0].atomic_num) && g.atoms[0].formal_charge === 0) {
      return true;
    }
    // 金属/硼/铝氢化物（含 B-H / Al-H / 负氢 [H-]）
    const amapG = new Map(g.atoms.map((a) => [a.id, a]));
    const hasHydrideCenter = g.atoms.some((a) => {
      if (a.atomic_num === 1 && a.formal_charge === -1) return true;
      if ((a.atomic_num === 5 || a.atomic_num === 13) && (a.implicit_h ?? 0) > 0) return true;
      return false;
    });
    if (hasHydrideCenter) return true;
    return g.bonds.some((b) => {
      const a1 = amapG.get(b.from);
      const a2 = amapG.get(b.to);
      if (!a1 || !a2) return false;
      const isH = (a: { atomic_num: number }) => a.atomic_num === 1;
      const isHydCarrier = (a: { atomic_num: number }) => a.atomic_num === 5 || a.atomic_num === 13 || ACTIVE_METAL_Z.has(a.atomic_num);
      return (isH(a1) && isHydCarrier(a2)) || (isH(a2) && isHydCarrier(a1));
    });
  });
  const allowH2Byproduct = opts?.allowH2 ?? (hasHydrideOrActiveMetal || (opts?.tempK ?? 298) >= 573);

  const isAnhydrous = isAnhydrousAproticContext(reactantGraphs, opts?.solvent);
  const combinedBasis = [...SMALL_BYPRODUCT_BASIS, ...dynamicBasis].filter((spec) => {
    if (spec.formula === 'H2' && !allowH2Byproduct) return false;
    if (spec.formula === 'CO2' && !hasDecarboxylationPrecursor) return false;
    if (systemHasStrongAcid && STRONG_BASE_BYPRODUCTS.has(spec.formula)) return false;
    if (isAnhydrous && AQUEOUS_HYDROXIDE_BYPRODUCTS.has(spec.formula)) return false;
    return true;
  });
  const eligible = combinedBasis.filter((spec) =>
    Object.keys(spec.atoms).every((zStr) => (diff.get(Number(zStr)) ?? 0) >= spec.atoms[Number(zStr)])
  );

  const matchesDiff = (picked: Array<{ spec: SmallByproductSpec; coeff: number }>): boolean => {
    const sum = new Map<number, number>();
    for (const { spec, coeff } of picked) {
      for (const [zStr, cnt] of Object.entries(spec.atoms)) {
        const z = Number(zStr);
        sum.set(z, (sum.get(z) ?? 0) + cnt * coeff);
      }
    }
    if (sum.size !== diff.size) return false;
    for (const [z, d] of diff.entries()) {
      if (sum.get(z) !== d) return false;
    }
    return true;
  };

  for (const s1 of eligible) {
    for (let c1 = 1; c1 <= 3; c1++) {
      if (matchesDiff([{ spec: s1, coeff: c1 }])) {
        return {
          balanced: true,
          byproducts: [{ spec: s1, coeff: c1 }],
          byproductsText: c1 > 1 ? `${c1} ${s1.formula}` : s1.formula,
          extraBondSumKj: s1.bondSumKj * c1,
          extraGasMoles: s1.isGas ? c1 : 0,
        };
      }
    }
  }
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      for (let c1 = 1; c1 <= 3; c1++) {
        for (let c2 = 1; c2 <= 3; c2++) {
          const pair = [
            { spec: eligible[i], coeff: c1 },
            { spec: eligible[j], coeff: c2 },
          ];
          if (matchesDiff(pair)) {
            return {
              balanced: true,
              byproducts: pair,
              byproductsText: pair.map((x) => (x.coeff > 1 ? `${x.coeff} ${x.spec.formula}` : x.spec.formula)).join(' + '),
              extraBondSumKj: eligible[i].bondSumKj * c1 + eligible[j].bondSumKj * c2,
              extraGasMoles: (eligible[i].isGas ? c1 : 0) + (eligible[j].isGas ? c2 : 0),
            };
          }
        }
      }
    }
  }

  return { balanced: false, byproducts: [], byproductsText: '', extraBondSumKj: 0, extraGasMoles: 0 };
}

/**
 * 残余原子强补齐器（即使 ReactionT5 输出疑似幻觉，也尽力将差额原子分解为“常见小分子 + 残余碎片”），
 * 用于展示完整副产物，并通过副产物的存在性与类型反推 T5 结论是否可靠。
 */
export function decomposeResidualByproducts(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  reactantCoeffs?: number[],
  opts?: { solvent?: SandboxSolvent }
): {
  extracted: Array<{
    formula: string;
    smiles: string;
    coeff: number;
    plausibility: 'common' | 'implausible' | 'residual';
    note: string;
  }>;
  residualFormula: string | null;
} {
  const countMap = (graphs: ChemGraph[], coeffs?: number[]) => {
    const m = new Map<number, number>();
    graphs.forEach((g, idx) => {
      const c = coeffs?.[idx] ?? 1;
      for (const a of g.atoms) {
        m.set(a.atomic_num, (m.get(a.atomic_num) ?? 0) + c);
        if (a.implicit_h > 0) m.set(1, (m.get(1) ?? 0) + a.implicit_h * c);
      }
    });
    return m;
  };
  const rMap = countMap(reactantGraphs, reactantCoeffs);
  const pMap = countMap([candidateGraph], [1]);
  const rem = new Map<number, number>();
  for (const z of new Set([...rMap.keys(), ...pMap.keys()])) {
    const d = (rMap.get(z) ?? 0) - (pMap.get(z) ?? 0);
    if (d > 0) rem.set(z, d);
  }
  if (rem.size === 0) return { extracted: [], residualFormula: null };

  const order = [6, 1, 7, 8, 9, 15, 16, 17, 35, 53, 3, 11, 12, 13, 19, 24, 25, 26, 29, 45, 46, 47, 78, 79];
  const fmt = (m: Map<number, number>): string =>
    [...m.entries()]
      .filter(([, v]) => v > 0)
      .sort(([a], [b]) => (order.indexOf(a) === -1 ? 999 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 999 : order.indexOf(b)))
      .map(([z, v]) => `${elementByNum(z).symbol}${v > 1 ? v : ''}`)
      .join('');

  const isAnhydrous = isAnhydrousAproticContext(reactantGraphs, opts?.solvent);
  // 按重原子数降序贪心剥离常见小分子副产物（无水非质子条件下排除水相氢氧化物）
  const sortedBasis = [...SMALL_BYPRODUCT_BASIS]
    .filter((spec) => !isAnhydrous || !AQUEOUS_HYDROXIDE_BYPRODUCTS.has(spec.formula))
    .sort((a, b) => {
    const ha = Object.entries(a.atoms).reduce((s, [z, v]) => s + (Number(z) === 1 ? 0 : v), 0);
    const hb = Object.entries(b.atoms).reduce((s, [z, v]) => s + (Number(z) === 1 ? 0 : v), 0);
    return hb - ha;
  });

  const extracted: Array<{
    formula: string;
    smiles: string;
    coeff: number;
    plausibility: 'common' | 'implausible' | 'residual';
    note: string;
  }> = [];

  for (const spec of sortedBasis) {
    let coeff = 0;
    while (coeff < 3) {
      const fits = Object.entries(spec.atoms).every(([zStr, cnt]) => (rem.get(Number(zStr)) ?? 0) >= cnt);
      if (!fits) break;
      for (const [zStr, cnt] of Object.entries(spec.atoms)) {
        const z = Number(zStr);
        const left = (rem.get(z) ?? 0) - cnt;
        if (left <= 0) rem.delete(z);
        else rem.set(z, left);
      }
      coeff += 1;
    }
    if (coeff > 0) {
      const suspicious = spec.formula === 'O2' || spec.formula === 'CO';
      extracted.push({
        formula: spec.formula,
        smiles: spec.smiles,
        coeff,
        plausibility: suspicious ? 'implausible' : 'common',
        note: suspicious ? '该小分子副产物在常规条件下极难自发生成' : '贪心剥离的常见小分子副产物',
      });
    }
    if (rem.size === 0) break;
  }

  const residualFormula = rem.size > 0 ? fmt(rem) : null;
  if (residualFormula) {
    extracted.push({
      formula: `[残余 ${residualFormula}]`,
      smiles: '',
      coeff: 1,
      plausibility: 'residual',
      note: '剩余原子无法组成常见稳定中性副产物，提示主产物可能存在 AI 幻觉',
    });
  }
  return { extracted, residualFormula };
}

/**
 * 轻度 AI 幻觉自动修复器（仅修复可确定性闭环的质子化态/形式电荷偏差，绝不盲改重原子骨架）：
 * - 场景：ReactionT5 偶发将中性产物写成去质子化阴离子（如 [O-]C(=O)R）或质子化阳离子（如 [NH3+]R），
 *   导致氢原子数偏差 ±1~2 且未配平。
 * - 策略：对候选图上的带电杂原子（O/N/S/P）尝试中和质子化态（补/去 1–2 个 H），重新通过
 *   autoCompleteSmallByproducts 校验；若能精确配平，则返回修复后的图与透明修补说明。
 * - 严禁盲改：若碳骨架少 CH₂ 或杂原子数多出/缺失（如 DBU 9C2N -> 8C2N 或 9C3N），直接返回 repaired=false 予以拦截。
 */
export function tryAutoRepairMildHallucination(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  reactantCoeffs?: number[]
): {
  repaired: boolean;
  repairedGraph: ChemGraph | null;
  repairSummary: string;
  byproducts?: Array<{ spec: SmallByproductSpec; coeff: number }>;
  byproductsText: string;
  extraBondSumKj: number;
  extraGasMoles: number;
} {
  // 1. 先检查重原子差：如果重原子本身出现负差（凭空多出重原子），不可自动修复
  const countHeavy = (graphs: ChemGraph[], coeffs?: number[]) => {
    const m = new Map<number, number>();
    graphs.forEach((g, idx) => {
      const c = coeffs?.[idx] ?? 1;
      for (const a of g.atoms) {
        if (a.atomic_num === 1) continue;
        m.set(a.atomic_num, (m.get(a.atomic_num) ?? 0) + c);
      }
    });
    return m;
  };
  const rHeavy = countHeavy(reactantGraphs, reactantCoeffs);
  const pHeavy = countHeavy([candidateGraph], [1]);
  for (const [z, pv] of pHeavy.entries()) {
    if (pv > (rHeavy.get(z) ?? 0)) {
      return { repaired: false, repairedGraph: null, repairSummary: '', byproductsText: '', extraBondSumKj: 0, extraGasMoles: 0 };
    }
  }

  // 2. 尝试对候选图中的独立带电杂原子（O-/S-/N- 补 H；NH3+/OH2+/NH+ 去 H）做质子化态中和
  // 物理底线：
  //   a) 禁止破坏共轭两性/配位偶极负原子（与形式正电荷原子直接成键的负原子，如叠氮 =[N+]=[N-]、硝基 [N+](=O)[O-]、亚砜/N-氧化物）
  //   b) 严格保持全局净电荷守恒（修补前后总形式电荷必须与反应物净电荷一致，严禁 0 -> +2 等电荷凭空漂移）
  //   c) 复检骨架重排合理性（checkRearrangementPlausibility）
  const reactantNetCharge = reactantGraphs.reduce(
    (sum, g, idx) =>
      sum + g.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0) * (reactantCoeffs?.[idx] ?? 1),
    0
  );
  const chargedHeteros = candidateGraph.atoms.filter(
    (a) => a.formal_charge !== 0 && [7, 8, 15, 16].includes(a.atomic_num)
  );
  if (chargedHeteros.length === 0) {
    return { repaired: false, repairedGraph: null, repairSummary: '', byproductsText: '', extraBondSumKj: 0, extraGasMoles: 0 };
  }

  const clone: ChemGraph = {
    ...candidateGraph,
    atoms: candidateGraph.atoms.map((a) => ({ ...a, pos_2d: [...a.pos_2d] as [number, number] })),
    bonds: candidateGraph.bonds.map((b) => ({ ...b })),
  };
  const cloneAtomMap = new Map(clone.atoms.map((a) => [a.id, a]));
  const isAdjacentToPositiveAtom = (atomId: number): boolean =>
    clone.bonds.some((b) => {
      const otherId = b.from === atomId ? b.to : b.to === atomId ? b.from : -1;
      if (otherId < 0) return false;
      const other = cloneAtomMap.get(otherId);
      return Boolean(other && (other.formal_charge || 0) > 0);
    });

  const edits: string[] = [];
  for (const a of clone.atoms) {
    if (![7, 8, 15, 16].includes(a.atomic_num)) continue;
    if (a.formal_charge < 0) {
      if (isAdjacentToPositiveAtom(a.id)) continue; // 保护叠氮/硝基/N-氧化物等共振偶极
      const addH = Math.min(2, Math.abs(a.formal_charge));
      a.implicit_h = (a.implicit_h || 0) + addH;
      a.formal_charge += addH;
      edits.push(`#${a.id} 补 ${addH} H 中和负电荷`);
    } else if (a.formal_charge > 0 && (a.implicit_h || 0) >= a.formal_charge) {
      const remH = a.formal_charge;
      a.implicit_h -= remH;
      a.formal_charge -= remH;
      edits.push(`#${a.id} 去 ${remH} H 中和正电荷`);
    }
  }
  if (edits.length === 0) {
    return { repaired: false, repairedGraph: null, repairSummary: '', byproductsText: '', extraBondSumKj: 0, extraGasMoles: 0 };
  }

  const repairedNetCharge = clone.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
  if (repairedNetCharge !== reactantNetCharge) {
    return { repaired: false, repairedGraph: null, repairSummary: '', byproductsText: '', extraBondSumKj: 0, extraGasMoles: 0 };
  }

  const recheck = autoCompleteSmallByproducts(reactantGraphs, clone, reactantCoeffs);
  const rearr = checkRearrangementPlausibility(reactantGraphs, clone, recheck.byproducts);
  if (recheck.balanced && rearr.plausible) {
    return {
      repaired: true,
      repairedGraph: clone,
      repairSummary: `轻度质子化幻觉已自动修正（${edits.join('，')}）${recheck.byproductsText ? `并补全副产物 ${recheck.byproductsText}` : ''}`,
      byproducts: recheck.byproducts,
      byproductsText: recheck.byproductsText,
      extraBondSumKj: recheck.extraBondSumKj,
      extraGasMoles: recheck.extraGasMoles,
    };
  }
  return { repaired: false, repairedGraph: null, repairSummary: '', byproductsText: '', extraBondSumKj: 0, extraGasMoles: 0 };
}

/** 判断单分子图是否为完全惰性的非张力饱和烷烃（仅含 C/H、全单键、无三元张力环，如十氢萘/环己烷/正己烷） */
export function isInertUnstrainedAlkaneGraph(g: ChemGraph): boolean {
  if (g.atoms.length === 0) return false;
  const carbons = g.atoms.filter((a) => a.atomic_num === 6);
  if (carbons.length === 0) return false;
  if (!g.atoms.every((a) => (a.atomic_num === 6 || a.atomic_num === 1) && (a.formal_charge ?? 0) === 0 && (a.radical_electrons ?? 0) === 0)) {
    return false;
  }
  if (g.bonds.some((b) => b.order > 1)) return false;
  // 排除三元张力环（环丙烷）
  const adj = new Map<number, Set<number>>();
  for (const a of g.atoms) adj.set(a.id, new Set());
  for (const b of g.bonds) {
    adj.get(b.from)?.add(b.to);
    adj.get(b.to)?.add(b.from);
  }
  for (const b of g.bonds) {
    const n1 = adj.get(b.from);
    const n2 = adj.get(b.to);
    if (n1 && n2) {
      for (const x of n1) {
        if (n2.has(x)) return false; // 3-membered ring
      }
    }
  }
  return true;
}

/**
 * 最大重排幅度（化学距离）约束门控：
 * 在分子式配平后、进入 ΔG 评估前，统计重原子键类型多重集的 L1 变化量与环数突变，
 * 拦截诸如「十氢萘 + 乙酸酐 → 全氢芴 + H2O + CO2」这类单步断/成键 > 6 根或无端扩环的动力学死锁幻觉。
 */
export function checkRearrangementPlausibility(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  byproducts: Array<{ spec: SmallByproductSpec; coeff: number }> = []
): { plausible: boolean; bondEditDistance: number; reason: string } {
  const bondHistogram = (graphs: ChemGraph[]) => {
    const hist = new Map<string, number>();
    for (const g of graphs) {
      const amap = new Map(g.atoms.map((a) => [a.id, a]));
      for (const b of g.bonds) {
        const a1 = amap.get(b.from);
        const a2 = amap.get(b.to);
        if (!a1 || !a2 || a1.atomic_num === 1 || a2.atomic_num === 1) continue;
        const z1 = Math.min(a1.atomic_num, a2.atomic_num);
        const z2 = Math.max(a1.atomic_num, a2.atomic_num);
        const ord = b.order >= 1.5 && b.order < 2 ? 1.5 : Math.round(b.order);
        const key = `${z1}-${z2}:${ord}`;
        hist.set(key, (hist.get(key) ?? 0) + 1);
      }
    }
    return hist;
  };

  const ringCount = (g: ChemGraph): number => {
    const heavyIds = new Set(g.atoms.filter((a) => a.atomic_num !== 1).map((a) => a.id));
    if (heavyIds.size === 0) return 0;
    const adj = new Map<number, number[]>();
    for (const id of heavyIds) adj.set(id, []);
    let e = 0;
    for (const b of g.bonds) {
      if (heavyIds.has(b.from) && heavyIds.has(b.to)) {
        adj.get(b.from)!.push(b.to);
        adj.get(b.to)!.push(b.from);
        e++;
      }
    }
    const vis = new Set<number>();
    let comps = 0;
    for (const id of heavyIds) {
      if (vis.has(id)) continue;
      comps++;
      const q = [id];
      vis.add(id);
      while (q.length > 0) {
        const cur = q.shift()!;
        for (const nb of adj.get(cur) ?? []) {
          if (!vis.has(nb)) { vis.add(nb); q.push(nb); }
        }
      }
    }
    return Math.max(0, e - heavyIds.size + comps);
  };

  const rHist = bondHistogram(reactantGraphs);
  const pHist = bondHistogram([candidateGraph]);
  // 常见重原子副产物的键型近似补入（CO2: 2×6-8:2, SO2: 2×8-16:2, NO2: 2×7-8:1.5）
  for (const { spec, coeff } of byproducts) {
    if (spec.formula === 'CO2') pHist.set('6-8:2', (pHist.get('6-8:2') ?? 0) + 2 * coeff);
    else if (spec.formula === 'SO2') pHist.set('8-16:2', (pHist.get('8-16:2') ?? 0) + 2 * coeff);
    else if (spec.formula === 'NO2') pHist.set('7-8:1.5', (pHist.get('7-8:1.5') ?? 0) + 2 * coeff);
  }

  let l1 = 0;
  const allKeys = new Set([...rHist.keys(), ...pHist.keys()]);
  for (const k of allKeys) {
    l1 += Math.abs((rHist.get(k) ?? 0) - (pHist.get(k) ?? 0));
  }

  const rRings = reactantGraphs.reduce((acc, g) => acc + ringCount(g), 0);
  const pRings = ringCount(candidateGraph);
  const hasInertAlkane = reactantGraphs.some(isInertUnstrainedAlkaneGraph);

  if (hasInertAlkane && pRings > rRings) {
    return {
      plausible: false,
      bondEditDistance: l1,
      reason: `惰性饱和烷烃体系中出现无端扩环（环数 ${rRings} → ${pRings}，重原子键变动 ${l1} 处），属于动力学死锁重排幻觉`,
    };
  }
  if (l1 > 6) {
    return {
      plausible: false,
      bondEditDistance: l1,
      reason: `骨架重排幅度超出常规单步反应上限（重原子键型变动 ${l1} > 6），疑似代数巧合配平幻觉`,
    };
  }
  return { plausible: true, bondEditDistance: l1, reason: '' };
}

/** 过渡金属配位络合物检测（如 K₃[Fe(CN)₆]、K₄[Fe(CN)₆]、[Co(NH₃)₆]Cl₃ 等），用于拦截不适用的有机共价图编辑与 Benson 基团加和 */
export function hasTransitionMetalCoordinationComplex(graphs: ChemGraph[]): boolean {
  const isTransitionMetal = (z: number): boolean =>
    (z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 72 && z <= 80);
  for (const g of graphs) {
    const hasTm = g.atoms.some((a) => isTransitionMetal(a.atomic_num));
    if (!hasTm) continue;
    const hasExplicitCoord =
      (g.coordination?.dative_bonds?.length ?? 0) > 0 ||
      (g.coordination?.multicenter_groups?.length ?? 0) > 0;
    if (hasExplicitCoord) return true;
    // 在无显式配位键时，若单张图同时含过渡金属与多个游离/解离配体（如 6×[C-]#N、NH₃、SCN⁻、CO）
    const cnLikeLigands = g.atoms.filter(
      (a) => (a.atomic_num === 6 || a.atomic_num === 7) && a.formal_charge < 0
    ).length;
    if (cnLikeLigands >= 2 || g.atoms.length >= 6) return true;
  }
  return false;
}

export interface SolventConflictReport {
  severity: 'fatal' | 'warning';
  kind:
    | 'electrophile_amide_sulfoxide'
    | 'hydride_protic_quench'
    | 'anhydride_halide_hydrolysis'
    | 'oxidant_ether_peroxide'
    | 'organolithium_halomethane_carbene'
    | 'hypervalent_fluoride_arene'
    | 'haloimide_anhydrous_thf';
  solvent: SandboxSolvent;
  solventLabel: string;
  title: string;
  shortReason: string;
  mechanism: string;
  safetyNotes: string[];
  offendingNodeIds: string[];
  offendingTitles: string[];
  recommendedSolvent: SandboxSolvent;
  recommendedSolventLabel: string;
}

const SOLVENT_DISPLAY_ZH: Record<SandboxSolvent, string> = {
  neat: '无溶剂',
  water: '水 H₂O',
  ccl4: '四氯化碳 CCl₄',
  dcm: '二氯甲烷 DCM',
  anhydrous_thf: '无水 THF',
  toluene: '甲苯 Toluene',
  acetonitrile: '乙腈 MeCN',
  dmso: 'DMSO',
  dmf: 'DMF',
  protic_alcohol: '醇相 ROH',
  liquid_nh3: '液氨 NH₃(l)',
};

/** 常见溶剂物理化学描述符表（Gutmann 给体数 DN / 受体数 AN / 质子性），用于无硬编码冲突计算 */
const SOLVENT_PHYS_PARAMS: Record<string, { dn: number; an: number; protic: boolean; nucleophilicDonor: boolean }> = {
  dmso: { dn: 29.8, an: 19.3, protic: false, nucleophilicDonor: true },
  dmf: { dn: 26.6, an: 16.0, protic: false, nucleophilicDonor: true },
  water: { dn: 18.0, an: 54.8, protic: true, nucleophilicDonor: true },
  protic_alcohol: { dn: 19.0, an: 37.9, protic: true, nucleophilicDonor: true },
  thf: { dn: 20.0, an: 8.0, protic: false, nucleophilicDonor: false },
  meCN: { dn: 14.1, an: 18.9, protic: false, nucleophilicDonor: false },
  dcm: { dn: 1.0, an: 20.4, protic: false, nucleophilicDonor: false },
  toluene: { dn: 0.1, an: 3.3, protic: false, nucleophilicDonor: false },
  hexane: { dn: 0.0, an: 0.0, protic: false, nucleophilicDonor: false },
};

/**
 * 基于分子图电子结构与拓扑计算强路易斯酸 / 亲氧亲电指数（零分子式死查表）：
 * - 识别酰卤/酸酐/磺酸酐（isAcylHalide / isAnhydride）
 * - 识别中心原子（B/Al/Si/P/S/Ge/As/Sn/Sb/Ti/Fe/Zn 等）连接 ≥2 个强吸电子卤素/氧配体且处于高氧化态或缺电子状态
 *   （如 AsF₅、SbF₅、PF₅、BF₃、AlCl₃、TiCl₄、SnCl₄、GeCl₄、PCl₅、PCl₃、POCl₃、SOCl₂、Tf₂O 等）
 */
function computeLewisElectrophileConflictScore(node: CanvasNode, p: SpeciesReactivityProfileLocal): {
  score: number;
  reason: string;
} {
  if (p.isAcylHalide || p.isAnhydride) {
    return { score: 0.92, reason: '强亲电酰卤/酸酐中心' };
  }
  if (p.waterSensitiveHalide) {
    return { score: 0.90, reason: '强亲氧可水解卤化物' };
  }
  const g = node.graph;
  if (!g || g.atoms.length < 3) return { score: 0, reason: '' };
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order });
    adj.get(b.to)?.push({ to: b.from, order: b.order });
  }
  const atomById = new Map(g.atoms.map((a) => [a.id, a]));
  const HALO_Z = new Set([9, 17, 35, 53]);
  // 缺电子/高价亲氧中心元素集合：B(5), Al(13), Si(14), P(15), S(16), Ti(22), Fe(26), Ga(31), Ge(32), As(33), Sn(50), Sb(51), Bi(83)
  const LEWIS_CENTER_Z = new Set([5, 13, 14, 15, 16, 22, 26, 31, 32, 33, 50, 51, 83]);
  let maxScore = 0;
  let bestReason = '';
  for (let i = 0; i < g.atoms.length; i++) {
    const a = g.atoms[i];
    if (!LEWIS_CENTER_Z.has(a.atomic_num)) continue;
    const nbs = adj.get(a.id) ?? [];
    let haloCount = 0;
    let oxoDoubleCount = 0;
    let bondOrderSum = 0;
    let hasCarbon = false;
    for (const e of nbs) {
      bondOrderSum += e.order;
      const nb = atomById.get(e.to);
      if (!nb) continue;
      if (HALO_Z.has(nb.atomic_num)) haloCount++;
      else if (nb.atomic_num === 8 && e.order >= 2) oxoDoubleCount++;
      else if (nb.atomic_num === 6) hasCarbon = true;
    }
    // 排除八面体惰性六氟化硫 SF₆（动力学屏蔽，不与 DMSO/DMF 反应）
    if (a.atomic_num === 16 && haloCount === 6 && oxoDoubleCount === 0) continue;
    // 排除纯四氟化碳/惰性全氟烷烃
    if (a.atomic_num === 6) continue;

    // 1) 主族/过渡金属强路易斯酸卤化物：如 AsF₅(5F)、SbF₅(5F)、PF₅(5F)、BF₃(3F)、AlCl₃(3Cl)、TiCl₄(4Cl)、SnCl₄(4Cl)、GeCl₄(4Cl)、PCl₅/PCl₃
    if (haloCount >= 3 && !hasCarbon) {
      const s = Math.min(1.0, 0.72 + haloCount * 0.05 + (bondOrderSum >= 5 ? 0.08 : 0));
      if (s > maxScore) {
        maxScore = s;
        bestReason = `高价/缺电子路易斯酸中心（配位 ${haloCount} 个强吸电子卤素）`;
      }
    }
    // 2) 氧卤化物（POCl₃ / SOCl₂ / SO₂Cl₂）：中心连 ≥2 卤素 + 双键氧
    if (haloCount >= 2 && oxoDoubleCount >= 1) {
      const s = 0.92;
      if (s > maxScore) {
        maxScore = s;
        bestReason = '强亲电氧卤化物中心';
      }
    }
    // 3) 强吸电子磺酸酐（如 Tf₂O，S(=O)₂–O–S(=O)₂ 带多氟取代）
    if (a.atomic_num === 16 && oxoDoubleCount >= 2 && bondOrderSum >= 6) {
      const pq = g.overlays?.partial_charges?.[i] ?? 0;
      if (pq > 0.35 || g.atoms.some((x) => x.atomic_num === 9)) {
        const s = 0.95;
        if (s > maxScore) {
          maxScore = s;
          bestReason = '强吸电子磺酰/磺酸酐亲电中心';
        }
      }
    }
  }
  return { score: maxScore, reason: bestReason };
}

/**
 * 第一遍快速溶剂-试剂相容性预检（< 1 ms，基于物理描述符计算而非分子式白名单）
 * - 使用溶剂 Gutmann 给体数 DN / 质子性 × 分子图路易斯酸性/亲电指数动态判定冲突，
 *   并精确返回发生副反应的反应物节点 ID（便于画布仅将红框溶剂卡片连线到冲突试剂）。
 */
export function inspectSolventReagentConflicts(
  nodes: CanvasNode[],
  solvent: SandboxSolvent,
  tempK = 298
): SolventConflictReport | null {
  if (nodes.length === 0 || solvent === 'neat') return null;
  const profiles = nodes.map(profileSpeciesLocal);
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const solventLabel = SOLVENT_DISPLAY_ZH[solvent] ?? solvent;
  const solvPhys = SOLVENT_PHYS_PARAMS[solvent] ?? { dn: 5.0, an: 10.0, protic: false, nucleophilicDonor: false };

  // 基于分子图电子结构计算亲电/路易斯酸冲突指数（彻底取代硬编码分子式名单）
  const electrophileScoreById = new Map<string, { score: number; reason: string }>();
  for (const p of profiles) {
    const node = nodeById.get(p.id);
    if (node) {
      electrophileScoreById.set(p.id, computeLewisElectrophileConflictScore(node, p));
    }
  }
  const isStrongElectrophileForDonorSolvent = (p: SpeciesReactivityProfileLocal): boolean =>
    (electrophileScoreById.get(p.id)?.score ?? 0) >= 0.78;

  // 1) 强路易斯酸 / 强亲电卤化物 / 酸酐 / 酰卤 × 高给体数亲核溶剂（DN >= 25：DMSO 29.8 / DMF 26.6）
  if (solvPhys.nucleophilicDonor && solvPhys.dn >= 25.0) {
    const offenders = profiles.filter(isStrongElectrophileForDonorSolvent);
    if (offenders.length > 0) {
      const hasActivatedArene = profiles.some(
        (p) =>
          p.hasAromaticRing &&
          !/硝基|蒽醌|苯甲酸|苯甲醛|nitro|anthraquinone/i.test(p.title) &&
          !isStrongElectrophileForDonorSolvent(p)
      );
      const hasAlcohol = profiles.some((p) => p.hasAlcoholOh && !isStrongElectrophileForDonorSolvent(p));
      const hasPOCl3OrOxalyl = offenders.some(
        (p) => p.formula === 'Cl3OP' || p.formula === 'C2Cl2O2' || /三氯氧磷|草酰氯|pocl3|oxalyl/i.test(p.title)
      );
      const hasOxalyl = offenders.some((p) => p.formula === 'C2Cl2O2' || /草酰氯|oxalyl/i.test(p.title));

      // 智能白名单豁免：经典 Vilsmeier-Haack（活化芳环 + POCl₃/(COCl)₂ + DMF）与低温 Swern 氧化（醇 + (COCl)₂ + DMSO, < 230 K）
      const isIntentionalVilsmeier = solvent === 'dmf' && hasPOCl3OrOxalyl && hasActivatedArene;
      const isIntentionalSwern = solvent === 'dmso' && hasOxalyl && hasAlcohol && tempK <= 235;
      if (!isIntentionalVilsmeier && !isIntentionalSwern) {
        const hasTf2O = offenders.some((p) => p.formula === 'C2F6O5S2' || /三氟甲磺酸酐|tf2o|triflic/i.test(p.title));
        const hasCyanoComplex = profiles.some((p) => {
          const g = nodeById.get(p.id)?.graph;
          return (
            /铁氰化钾|亚铁氰化钾|氰化|ferricyanide|ferrocyanide|cyanide/i.test(p.title) ||
            (g !== undefined &&
              hasTransitionMetalCoordinationComplex([g]) &&
              g.atoms.some((a) => a.atomic_num === 6) &&
              g.atoms.some((a) => a.atomic_num === 7))
          );
        });
        const offenderNames = offenders.map((p) => p.title);
        const topReason = electrophileScoreById.get(offenders[0].id)?.reason || '强路易斯酸/亲电中心';
        const safetyNotes: string[] = [];
        if (hasTf2O && solvent === 'dmf') {
          safetyNotes.push(
            '若 DMF 含微量水分，Tf₂O 会迅速水解放出 2 当量超强酸 TfOH（三氟甲磺酸）并伴随显著放热。'
          );
        }
        if (hasCyanoComplex) {
          safetyNotes.push(
            '铁氰化钾等过渡金属配合物在无水 DMF 中溶解度极低且 6 个 CN⁻ 配位惰性；若体系遇水产酸叠加放热，强酸接触氰配合物存在分解并释出剧毒 HCN↑ 的安全风险。'
          );
        }
        const mechanism =
          hasTf2O && solvent === 'dmf'
            ? `强亲电试剂 Tf₂O 与亲核酰胺溶剂 DMF（Gutmann DN = ${solvPhys.dn}）在 ${Math.round(tempK)} K 下会迅速放热反应，生成高活性 Vilsmeier 型亚胺鎓盐 [Me₂N=CH–OTf]⁺ TfO⁻，直接消耗试剂，不能将 DMF 当作惰性介质。`
            : solvent === 'dmf'
              ? `${offenderNames.join(' / ')}（${topReason}）与高给体数亲核酰胺溶剂 DMF（Gutmann DN = ${solvPhys.dn}）在 ${Math.round(tempK)} K 下易放热配位或生成 Vilsmeier 型亚胺鎓盐，消耗亲电试剂并干扰主反应。`
              : `${offenderNames.join(' / ')}（${topReason}）与高给体数强氧供体溶剂 DMSO（Gutmann DN = ${solvPhys.dn}）在 ${Math.round(tempK)} K 下极易发生强烈放热的路易斯酸碱配位淬灭或 Swern/Pummerer 型分解副反应，常温存在失控风险。`;

        return {
          severity: 'fatal',
          kind: 'electrophile_amide_sulfoxide',
          solvent,
          solventLabel,
          title: `试剂与溶剂不相容（${offenderNames[0]} + ${solventLabel} 放热配位/副反应）`,
          shortReason: `${offenderNames.join(' / ')} 与高给体数溶剂 ${solventLabel}（DN=${solvPhys.dn}）不相容，建议改用非亲核介质（如无溶剂 / DCM）`,
          mechanism,
          safetyNotes,
          offendingNodeIds: offenders.map((p) => p.id),
          offendingTitles: offenderNames,
          recommendedSolvent: 'dcm',
          recommendedSolventLabel: SOLVENT_DISPLAY_ZH.dcm,
        };
      }
    }
  }

  // 2) 强氢负离子还原剂 / 有机金属 × 水 / 醇相质子溶剂
  if (
    solvent === 'water' ||
    solvent === 'protic_alcohol' ||
    (solvent as string) === 'meoh' ||
    (solvent as string) === 'etoh'
  ) {
    const hydrides = profiles.filter((p) => p.isStrongHydride);
    if (hydrides.length > 0) {
      const names = hydrides.map((p) => p.title);
      return {
        severity: 'fatal',
        kind: 'hydride_protic_quench',
        solvent,
        solventLabel,
        title: `试剂与溶剂不相容（${names[0]} + ${solventLabel} 剧烈淬灭）`,
        shortReason: `强氢负离子试剂（${names.join(' / ')}）遇 ${solventLabel} 会剧烈放热并析出易燃 H₂↑`,
        mechanism: `${names.join(' / ')} 在 ${solventLabel} 中会瞬间发生不可逆质子淬灭并剧烈放热析出 H₂↑，请改用严格无水非质子溶剂（如无水 THF）。`,
        safetyNotes: ['严禁在敞口或未控温条件下将强氢负离子试剂直接加入水/醇相介质，存在起火爆炸风险。'],
        offendingNodeIds: hydrides.map((p) => p.id),
        offendingTitles: names,
        recommendedSolvent: 'anhydrous_thf',
        recommendedSolventLabel: SOLVENT_DISPLAY_ZH.anhydrous_thf,
      };
    }

    // 3) 强吸湿亲电酸酐（如 Tf₂O）× 水 / 醇相（易迅速水解产超强酸 TfOH）
    const moistureSensitive = profiles.filter(
      (p) => p.formula === 'C2F6O5S2' || /三氟甲磺酸酐|tf2o|triflic\s*anhydride/i.test(p.title)
    );
    if (moistureSensitive.length > 0) {
      const names = moistureSensitive.map((p) => p.title);
      return {
        severity: 'fatal',
        kind: 'anhydride_halide_hydrolysis',
        solvent,
        solventLabel,
        title: `试剂与溶剂不相容（${names[0]} 在 ${solventLabel} 中剧烈水解）`,
        shortReason: `${names.join(' / ')} 遇 ${solventLabel} 会迅速放热分解生成超强酸 TfOH / 磺酸酯`,
        mechanism: `${names.join(' / ')} 对质子溶剂高度敏感，在 ${solventLabel} 中会迅速放热消耗并释放强酸 TfOH，应改用无水二氯甲烷（DCM）等非亲核溶剂。`,
        safetyNotes: ['Tf₂O 水解放热剧烈且生成强腐蚀性超强酸 TfOH。'],
        offendingNodeIds: moistureSensitive.map((p) => p.id),
        offendingTitles: names,
        recommendedSolvent: 'dcm',
        recommendedSolventLabel: SOLVENT_DISPLAY_ZH.dcm,
      };
    }
  }

  // 4) 强氧化剂 × 无水 THF 等醚类溶剂
  if (solvent === 'anhydrous_thf') {
    const strongOx = profiles.filter((p) => (p.oxidantE0V ?? 0) >= 0.9 && !p.isDioxygen);
    if (strongOx.length > 0) {
      const names = strongOx.map((p) => p.title);
      return {
        severity: 'fatal',
        kind: 'oxidant_ether_peroxide',
        solvent,
        solventLabel,
        title: `试剂与溶剂不相容（强氧化剂 + ${solventLabel} 氧化失控风险）`,
        shortReason: `强氧化剂（${names.join(' / ')}）与醚类溶剂 ${solventLabel} 共存易引发剧烈氧化开环与过氧化风险`,
        mechanism: `${names.join(' / ')} 与醚类溶剂 THF 的 α-C–H 键极易发生剧烈氧化副反应甚至形成过氧化物，建议改用乙腈或水相介质。`,
        safetyNotes: ['强氧化剂与醚类溶剂混合存在放热失控与过氧化物爆炸风险。'],
        offendingNodeIds: strongOx.map((p) => p.id),
        offendingTitles: names,
        recommendedSolvent: 'acetonitrile',
        recommendedSolventLabel: SOLVENT_DISPLAY_ZH.acetonitrile,
      };
    }
  }

  // 5) 有机锂试剂 (C-Li) × 卤代甲烷溶剂 (DCM / CCl4 / CHCl3) at T > 208 K
  if ((solvent === 'dcm' || solvent === 'ccl4' || (solvent as string) === 'chcl3') && tempK > 208) {
    const organolithiums = nodes.filter((n) =>
      n.graph.bonds.some((b) => {
        const a1 = n.graph.atoms.find((a) => a.id === b.from);
        const a2 = n.graph.atoms.find((a) => a.id === b.to);
        return (a1?.atomic_num === 6 && a2?.atomic_num === 3) || (a2?.atomic_num === 6 && a1?.atomic_num === 3);
      })
    );
    if (organolithiums.length > 0) {
      const names = organolithiums.map((n) => n.title);
      return {
        severity: 'fatal',
        kind: 'organolithium_halomethane_carbene',
        solvent,
        solventLabel,
        title: `试剂与溶剂不相容（${names[0]} + ${solventLabel} 爆炸性卡宾分解）`,
        shortReason: `有机锂在 ${solventLabel}（>${208} K）中会迅速夺质子生成 LiCHCl₂ 并分解为 :CHCl 卡宾引发失控爆炸`,
        mechanism: `${names.join(' / ')} 在 ${Math.round(tempK)} K 的 ${solventLabel} 中会剧烈放热去质子化生成不稳定卤代甲基锂（如 LiCHCl₂，-65 °C 以上即分解为 :CHCl 卡宾与 LiCl），请改用无水正己烷/环己烷或低温 (-78 °C) 无水 THF。`,
        safetyNotes: ['严禁在室温下将正丁基锂等有机锂加入二氯甲烷或四氯化碳中，存在喷料与爆炸风险。'],
        offendingNodeIds: organolithiums.map((n) => n.id),
        offendingTitles: names,
        recommendedSolvent: 'anhydrous_thf',
        recommendedSolventLabel: SOLVENT_DISPLAY_ZH.anhydrous_thf,
      };
    }
  }

  // 6) 高价强氧化氟化物 (AsF5 / SbF5 / XeF2) × 芳烃溶剂 (甲苯 / 苯) at T > 240 K
  if ((solvent === 'toluene' || (solvent as string) === 'benzene') && tempK > 240) {
    const oxFluorides = nodes.filter((n) =>
      n.graph.atoms.some((a) => {
        if (![33, 51, 53, 54].includes(a.atomic_num)) return false;
        const fCnt = n.graph.bonds.filter((b) => {
          const o = b.from === a.id ? b.to : b.to === a.id ? b.from : -1;
          return n.graph.atoms.some((x) => x.id === o && x.atomic_num === 9);
        }).length;
        return ([33, 51, 53].includes(a.atomic_num) && fCnt >= 4) || (a.atomic_num === 54 && fCnt >= 2);
      })
    );
    if (oxFluorides.length > 0) {
      const names = oxFluorides.map((n) => n.title);
      return {
        severity: 'fatal',
        kind: 'hypervalent_fluoride_arene',
        solvent,
        solventLabel,
        title: `试剂与溶剂不相容（${names[0]} + ${solventLabel} 亲电砷化/氧化聚合）`,
        shortReason: `高价强氧化氟化物（${names.join(' / ')}）会直接氧化/芳基化 ${solventLabel} 并生成 HF 超强酸`,
        mechanism: `${names.join(' / ')} 在 ${Math.round(tempK)} K 下会与芳烃溶剂 ${solventLabel} 发生竞争性亲电取代/单电子氧化及阳离子聚合，同时释放 HF。建议改用无溶剂/液态 SO₂/SO₂ClF 或全氟代烃介质。`,
        safetyNotes: ['严禁忽视 HF 腐蚀性气体与放热副反应风险；普通玻璃仪器会被迅速腐蚀。'],
        offendingNodeIds: oxFluorides.map((n) => n.id),
        offendingTitles: names,
        recommendedSolvent: 'neat',
        recommendedSolventLabel: SOLVENT_DISPLAY_ZH.neat,
      };
    }
  }

  // 7) N-卤代酰亚胺 (NBS / NCS) × 无水 THF（室温缺少水捕手，易诱发 α-醚位 C-H 副反应）
  if (solvent === 'anhydrous_thf' && tempK >= 285 && !nodes.some((n) => n.graph.atoms.length === 1 && n.graph.atoms[0].atomic_num === 8 && (n.graph.atoms[0].implicit_h ?? 0) >= 2)) {
    const haloimides = nodes.filter((n) =>
      n.graph.bonds.some((b) => {
        const a1 = n.graph.atoms.find((a) => a.id === b.from);
        const a2 = n.graph.atoms.find((a) => a.id === b.to);
        const nAtom = a1?.atomic_num === 7 && [17, 35].includes(a2?.atomic_num ?? 0) ? a1 : a2?.atomic_num === 7 && [17, 35].includes(a1?.atomic_num ?? 0) ? a2 : null;
        if (!nAtom) return false;
        const coCount = n.graph.bonds.filter((nb) => {
          const cid = nb.from === nAtom.id ? nb.to : nb.to === nAtom.id ? nb.from : -1;
          return cid > 0 && n.graph.atoms.some((ca) => ca.id === cid && ca.atomic_num === 6) && n.graph.bonds.some((cb) => (cb.from === cid || cb.to === cid) && cb.order === 2 && n.graph.atoms.some((oa) => (oa.id === cb.from || oa.id === cb.to) && oa.atomic_num === 8));
        }).length;
        return coCount >= 2;
      })
    );
    if (haloimides.length > 0) {
      const names = haloimides.map((n) => n.title);
      return {
        severity: 'warning',
        kind: 'haloimide_anhydrous_thf',
        solvent,
        solventLabel,
        title: `条件提示：${names[0]} 在严格无水 THF 中缺乏捕手`,
        shortReason: `无水 THF 无法提供水相开环捕手生成溴代醇，且 α-醚位 C–H 易发生竞争副反应`,
        mechanism: `${names.join(' / ')} 与烯烃制备溴代醇需使用含水 THF（如 THF/H₂O 4:1）；烯丙位溴代需改用 CCl₄/环己烷 + 引发剂或光照。`,
        safetyNotes: [],
        offendingNodeIds: haloimides.map((n) => n.id),
        offendingTitles: names,
        recommendedSolvent: 'water',
        recommendedSolventLabel: SOLVENT_DISPLAY_ZH.water,
      };
    }
  }

  return null;
}
