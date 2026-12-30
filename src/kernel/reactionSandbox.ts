/**
 * 「宇宙沙盒」式化学反应条件与动力学竞争推演引擎（纯离线）
 * 学生可自由投入底物与多种试剂，调节温度 T、溶剂极性/质子性、热(Δ)/光(hν)与酸碱环境：
 * 1. 先执行确定性试剂同锅互斥体检（拦截 NaOH + PCl3、H2O + LiAlH4 等自毁组合）；
 * 2. 自动识别底物官能团与试剂角色；
 * 3. 基于 Eyring 方程 ΔG‡(T) = ΔH‡ - TΔS‡ + ΔΔG‡_solv 实时计算多条竞争机理的活化能垒、
 *    速率常数 k(T) 与产物分支比 (%)，自动引用经典化学机理知识库；
 * 4. 构造可确定性生成的产物 SMILES，或对复杂多官能团体系一键转交离线 ReactionT5v2-forward 模型。
 */

import { KB_OVER_H, R_GAS } from './physChemEngine';
import {
  MECHANISM_KNOWLEDGE_BASE,
  type EnergyStationaryPoint,
  type KnownMechanismEntry,
} from '../data/mechanismKnowledgeBase';
import { checkReagentCompatibility, parseReagentsInput, type ReagentConflict } from './reagentSafety';
import type { ChemGraph } from './types';

export type SolventClass = 'polar_aprotic' | 'polar_protic' | 'nonpolar';
export type EnergyMode = 'thermal' | 'photochemical';

export interface SandboxConditions {
  tempK: number; // 200 ~ 500 K
  solvent: SolventClass;
  energyMode: EnergyMode;
  ph: number; // 0 ~ 14
}

export interface SandboxPathwayOutcome {
  mechanism: KnownMechanismEntry;
  deltaGBarrierKj: number;
  rateConstantS: number;
  branchingPercent: number;
  predictedProductSmiles: string | null;
  predictedProductName: string | null;
  conditionNote: string;
  energyProfile: EnergyStationaryPoint[];
}

export interface SandboxSimulationResult {
  substrateSummary: string;
  detectedFeatures: string[];
  reagentConflicts: ReagentConflict[];
  pathways: SandboxPathwayOutcome[];
  recommendOfflineAi: boolean;
  aiRecommendationReason: string | null;
}

export interface QuickSubstancePreset {
  id: string;
  name: string;
  formula: string;
  smiles: string;
  role: 'substrate' | 'reagent';
  note: string;
}

export const SANDBOX_SUBSTANCE_PRESETS: QuickSubstancePreset[] = [
  { id: 'me_br', name: '溴乙烷 (1° 卤代烃)', formula: 'CH₃CH₂Br', smiles: 'CCBr', role: 'substrate', note: '经典 Sₙ2 / E2 竞争底物' },
  { id: 'ipr_br', name: '2-溴丙烷 (2° 卤代烃)', formula: '(CH₃)₂CHBr', smiles: 'CC(C)Br', role: 'substrate', note: '温度与溶剂敏感型 Sₙ2/E2/Sₙ1 交叉底物' },
  { id: 'tbu_br', name: '叔丁基溴 (3° 卤代烃)', formula: '(CH₃)₃CBr', smiles: 'CC(C)(C)Br', role: 'substrate', note: '经典 Sₙ1 / E1 / E2 底物' },
  { id: 'butadiene', name: '1,3-丁二烯 (共轭二烯)', formula: 'C₄H₆', smiles: 'C=CC=C', role: 'substrate', note: 'Diels–Alder [4+2] / 光化学 [2+2] 底物' },
  { id: 'cyclohexene', name: '环己烯 (烯烃)', formula: 'C₆H₁₀', smiles: 'C1=CCCCC1', role: 'substrate', note: '亲电加成 / 光化学 [2+2] 底物' },
  { id: 'benzene', name: '苯 (芳环)', formula: 'C₆H₆', smiles: 'c1ccccc1', role: 'substrate', note: '亲电芳香取代 SₑAr 底物' },
  { id: 'acetone', name: '丙酮 (酮羰基)', formula: 'C₃H₆O', smiles: 'CC(=O)C', role: 'substrate', note: '亲核加成 / 还原底物' },
  { id: 'accl', name: '乙酰氯 (酰氯)', formula: 'CH₃COCl', smiles: 'CC(=O)Cl', role: 'substrate', note: '高活性亲核酰基取代底物' },
  { id: 'r_naoh', name: '氢氧化钠 (NaOH)', formula: 'NaOH', smiles: '[Na+].[OH-]', role: 'reagent', note: '强亲核试剂 / 强碱' },
  { id: 'r_tbuok', name: '叔丁醇钾 (t-BuOK)', formula: 't-BuOK', smiles: '[K+].CC(C)(C)[O-]', role: 'reagent', note: '大位阻强碱（强推 E2）' },
  { id: 'r_nacn', name: '氰化钠 (NaCN)', formula: 'NaCN', smiles: '[Na+].[C-]#N', role: 'reagent', note: '强亲核弱碱（强推 Sₙ2）' },
  { id: 'r_etoh', name: '乙醇 / 水 (EtOH/H₂O)', formula: 'EtOH', smiles: 'CCO', role: 'reagent', note: '弱亲核质子溶剂（溶剂解 Sₙ1/E1）' },
  { id: 'r_ethene', name: '乙烯 / 马来酸酐 (亲双烯体)', formula: 'C₂H₄', smiles: 'C=C', role: 'reagent', note: 'Diels–Alder [4+2] 亲双烯体' },
  { id: 'r_hbr', name: '溴化氢 (HBr)', formula: 'HBr', smiles: 'Br', role: 'reagent', note: '烯烃马氏亲电加成' },
  { id: 'r_br2', name: '溴 (Br₂ / FeBr₃)', formula: 'Br₂', smiles: 'BrBr', role: 'reagent', note: '烯烃反式加成 / 芳环溴代' },
  { id: 'r_nabh4', name: '硼氢化钠 (NaBH₄)', formula: 'NaBH₄', smiles: '[Na+].[BH4-]', role: 'reagent', note: '温和醛酮还原剂' },
  { id: 'r_pcl3', name: '三氯化磷 (PCl₃)', formula: 'PCl₃', smiles: 'ClP(Cl)Cl', role: 'reagent', note: '氯化/酰氯化试剂（禁与强碱/水同锅）' },
];

interface SubstrateProfile {
  hasAlkylHalide: boolean;
  halideDegree: 1 | 2 | 3 | 0;
  hasConjugatedDiene: boolean;
  hasAlkene: boolean;
  hasAromaticRing: boolean;
  hasAcylHalide: boolean;
  hasCarbonyl: boolean;
  hasAcidicOH: boolean;
  isComplexMultiFunctional: boolean;
  features: string[];
}

function inspectSubstrate(graph: ChemGraph, smilesHint?: string): SubstrateProfile {
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order });
    adj.get(b.to)?.push({ to: b.from, order: b.order });
  }

  let hasAlkylHalide = false;
  let halideDegree: 1 | 2 | 3 | 0 = 0;
  let hasAlkene = false;
  let hasConjugatedDiene = false;
  let hasAromaticRing = false;
  let hasAcylHalide = false;
  let hasCarbonyl = false;
  let hasAcidicOH = false;

  const doubleBondedC = new Set<number>();
  for (const b of graph.bonds) {
    const a = atomMap.get(b.from);
    const c = atomMap.get(b.to);
    if (!a || !c) continue;
    if (b.order === 2 && a.atomic_num === 6 && c.atomic_num === 6) {
      hasAlkene = true;
      doubleBondedC.add(a.id);
      doubleBondedC.add(c.id);
    }
    if (b.order === 2 && ((a.atomic_num === 6 && c.atomic_num === 8) || (c.atomic_num === 6 && a.atomic_num === 8))) {
      hasCarbonyl = true;
      const cAtom = a.atomic_num === 6 ? a : c;
      const cNbrs = adj.get(cAtom.id) ?? [];
      if (cNbrs.some((n) => [17, 35].includes(atomMap.get(n.to)?.atomic_num ?? 0))) {
        hasAcylHalide = true;
      }
      if (cNbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8 && (atomMap.get(n.to)?.implicit_h ?? 0) > 0)) {
        hasAcidicOH = true;
      }
    }
  }

  // Check conjugated diene: two C=C connected by a C-C single bond
  for (const b of graph.bonds) {
    if (b.order === 1 && doubleBondedC.has(b.from) && doubleBondedC.has(b.to)) {
      hasConjugatedDiene = true;
    }
  }

  // Rough aromatic ring heuristic: >= 6 carbon/hetero ring with >= 3 double bonds (or lowercase smiles)
  if (doubleBondedC.size >= 6 || (smilesHint && /c1.*1/.test(smilesHint))) {
    hasAromaticRing = true;
  }

  // Check sp3 C-X (Cl, Br, I)
  for (const b of graph.bonds) {
    if (b.order !== 1) continue;
    const a = atomMap.get(b.from);
    const c = atomMap.get(b.to);
    if (!a || !c) continue;
    const isHal = (z: number) => z === 17 || z === 35 || z === 53;
    if (a.atomic_num === 6 && isHal(c.atomic_num) && !doubleBondedC.has(a.id)) {
      const cNbrs = adj.get(a.id) ?? [];
      const isCarbonylC = cNbrs.some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
      if (!isCarbonylC) {
        hasAlkylHalide = true;
        const carbonNeighbors = cNbrs.filter((n) => atomMap.get(n.to)?.atomic_num === 6).length;
        halideDegree = Math.min(3, Math.max(1, carbonNeighbors)) as 1 | 2 | 3;
      }
    } else if (c.atomic_num === 6 && isHal(a.atomic_num) && !doubleBondedC.has(c.id)) {
      const cNbrs = adj.get(c.id) ?? [];
      const isCarbonylC = cNbrs.some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
      if (!isCarbonylC) {
        hasAlkylHalide = true;
        const carbonNeighbors = cNbrs.filter((n) => atomMap.get(n.to)?.atomic_num === 6).length;
        halideDegree = Math.min(3, Math.max(1, carbonNeighbors)) as 1 | 2 | 3;
      }
    }
  }

  const features: string[] = [];
  if (hasAlkylHalide) features.push(`${halideDegree}° 饱和卤代烃 (C–X)`);
  if (hasAcylHalide) features.push('酰卤 (R–COCl)');
  if (hasAcidicOH) features.push('羧酸 / 酸性羟基');
  if (hasCarbonyl && !hasAcylHalide) features.push('羰基 (C=O)');
  if (hasAromaticRing) features.push('芳香共轭环');
  if (hasConjugatedDiene && !hasAromaticRing) features.push('共轭二烯 (4π)');
  if (hasAlkene && !hasAromaticRing && !hasConjugatedDiene) features.push('烯烃双键 (C=C)');
  if (features.length === 0) features.push('饱和骨架 / 其他官能团');

  const isComplexMultiFunctional = graph.atoms.length >= 14 && features.length >= 3;

  return {
    hasAlkylHalide,
    halideDegree,
    hasConjugatedDiene,
    hasAlkene,
    hasAromaticRing,
    hasAcylHalide,
    hasCarbonyl,
    hasAcidicOH,
    isComplexMultiFunctional,
    features,
  };
}

function scaleEnergyProfile(base: EnergyStationaryPoint[], barrierKj: number): EnergyStationaryPoint[] {
  const maxBase = Math.max(...base.filter((p) => p.kind === 'ts').map((p) => p.energyKj), 1);
  const ratio = barrierKj / maxBase;
  return base.map((p) =>
    p.kind === 'ts' || p.kind === 'intermediate'
      ? { ...p, energyKj: Number((p.energyKj * ratio).toFixed(1)) }
      : { ...p }
  );
}

export function simulateReactionSandbox(
  substrateGraph: ChemGraph,
  rawReagents: string,
  conditions: SandboxConditions,
  substrateSmiles?: string
): SandboxSimulationResult {
  const profile = inspectSubstrate(substrateGraph, substrateSmiles);
  const reagentConflicts = checkReagentCompatibility(rawReagents);
  const { smilesList, tags } = parseReagentsInput(rawReagents);
  const rawLower = rawReagents.toLowerCase();

  const T = Math.max(180, Math.min(600, conditions.tempK));
  const isBulkyBase = /t-?buo|叔丁醇|lda|dbu/i.test(rawLower);
  const isStrongBase = tags.has('strong_base') || isBulkyBase || conditions.ph >= 11;
  const isGoodNucWeakBase = tags.has('cyanide') || /nacn|kcn|ki|nai|sh|rs/i.test(rawLower);
  const isWeakNucProtic = tags.has('water') || tags.has('protic') || conditions.solvent === 'polar_protic';
  const hasDienophile = /c=c|乙烯|马来酸|丙烯酸|dienophile/i.test(rawLower) || smilesList.some((s) => s.includes('='));
  const hasElectrophileAcid = tags.has('strong_acid') || /hbr|hcl|hi|溴化氢/i.test(rawLower);
  const hasHalogen = tags.has('halogen') || /br2|cl2|溴|氯/i.test(rawLower);
  const hasHydride = tags.has('strong_hydride') || tags.has('mild_hydride') || /nabh4|lialh4|格氏|mgbr/i.test(rawLower);

  const candidates: Array<{
    mech: KnownMechanismEntry;
    barrierKj: number;
    productSmiles: string | null;
    productName: string | null;
    note: string;
  }> = [];

  // 1. Haloalkane Competition: SN2 vs E2 vs SN1 vs E1 (Classic Undergraduate Core!)
  if (profile.hasAlkylHalide) {
    // Base Eyring ΔG‡(T) = ΔH‡ - TΔS‡/1000
    const solvAproticBonus = conditions.solvent === 'polar_aprotic' ? -12 : conditions.solvent === 'polar_protic' ? +8 : +10;
    const solvProticIonBonus = conditions.solvent === 'polar_protic' ? -16 : conditions.solvent === 'polar_aprotic' ? +10 : +24;

    // SN2
    if (profile.halideDegree < 3 && (isStrongBase || isGoodNucWeakBase || isWeakNucProtic)) {
      const m = MECHANISM_KNOWLEDGE_BASE.sn2;
      let dH = m.typicalDeltaHKj;
      if (profile.halideDegree === 2) dH += 4;
      if (isBulkyBase) dH += 26; // bulky base sterically blocks backside attack!
      if (isGoodNucWeakBase) dH -= 10;
      const barrier = Math.max(25, dH - (T * m.typicalDeltaSJ) / 1000 + solvAproticBonus);
      const prodSmiles = isGoodNucWeakBase
        ? profile.halideDegree === 1 ? 'CCC#N' : 'CC(C)C#N'
        : profile.halideDegree === 1 ? 'CCO' : 'CC(C)O';
      candidates.push({
        mech: m,
        barrierKj: barrier,
        productSmiles: prodSmiles,
        productName: isGoodNucWeakBase ? '腈取代产物 (构型翻转)' : '醇/醚取代产物 (构型翻转)',
        note: `极性${conditions.solvent === 'polar_aprotic' ? '非质子溶剂加速' : '质子溶剂溶剂化减速'}；${profile.halideDegree}° 卤代烃背面位阻${profile.halideDegree === 1 ? '小' : '中等'}`,
      });
    }

    // E2
    if (isStrongBase || isBulkyBase) {
      const m = MECHANISM_KNOWLEDGE_BASE.e2;
      let dH = m.typicalDeltaHKj;
      if (profile.halideDegree === 1) dH += 10;
      if (profile.halideDegree === 3) dH -= 8;
      if (isBulkyBase) dH -= 10;
      const barrier = Math.max(25, dH - (T * m.typicalDeltaSJ) / 1000 + (conditions.solvent === 'polar_aprotic' ? -6 : 0));
      const prodSmiles = profile.halideDegree === 1 ? 'C=C' : profile.halideDegree === 2 ? 'CC=C' : 'CC(=C)C';
      candidates.push({
        mech: m,
        barrierKj: barrier,
        productSmiles: prodSmiles,
        productName: profile.halideDegree === 3 ? '异丁烯 (E2 消除)' : profile.halideDegree === 2 ? '丙烯 (E2 消除)' : '乙烯 (E2 消除)',
        note: `温度 T = ${T} K（升温因熵项更利于消除）${isBulkyBase ? ' + 大位阻强碱显著压低 E2 相对能垒' : ''}`,
      });
    }

    // SN1 & E1 (favored for 3° and 2° in polar protic)
    if (profile.halideDegree >= 2 && (isWeakNucProtic || !isStrongBase)) {
      const mSn1 = MECHANISM_KNOWLEDGE_BASE.sn1;
      const degShift = profile.halideDegree === 3 ? -12 : +12;
      const barrierSn1 = Math.max(25, mSn1.typicalDeltaHKj + degShift - (T * mSn1.typicalDeltaSJ) / 1000 + solvProticIonBonus);
      candidates.push({
        mech: mSn1,
        barrierKj: barrierSn1,
        productSmiles: profile.halideDegree === 3 ? 'CC(C)(C)O' : 'CC(C)O',
        productName: profile.halideDegree === 3 ? '叔丁醇 (Sₙ1 外消旋化)' : '异丙醇 (Sₙ1)',
        note: `${profile.halideDegree}° 碳正离子稳定性${profile.halideDegree === 3 ? '高' : '中等'}；极性质子溶剂稳定离去基`,
      });

      const mE1 = MECHANISM_KNOWLEDGE_BASE.e1;
      const barrierE1 = Math.max(25, mE1.typicalDeltaHKj + degShift - (T * mE1.typicalDeltaSJ) / 1000 + solvProticIonBonus);
      candidates.push({
        mech: mE1,
        barrierKj: barrierE1,
        productSmiles: profile.halideDegree === 3 ? 'CC(=C)C' : 'CC=C',
        productName: 'Zaitsev 消除烯烃 (E1)',
        note: `与 Sₙ1 共用碳正离子中间体；T = ${T} K 升温提升 E1 消除比例`,
      });
    }
  }

  // 2. Pericyclic: Diels-Alder [4+2] (Thermal allowed) vs [2+2] (Photochemical allowed)
  if (profile.hasConjugatedDiene && !profile.hasAromaticRing && (hasDienophile || rawReagents.trim() === '')) {
    if (conditions.energyMode === 'thermal') {
      const m = MECHANISM_KNOWLEDGE_BASE.diels_alder;
      const barrier = Math.max(30, m.typicalDeltaHKj - (T * m.typicalDeltaSJ) / 1000);
      candidates.push({
        mech: m,
        barrierKj: barrier,
        productSmiles: 'C1=CCCCC1',
        productName: '环己烯加合物 ([4+2] 协同)',
        note: '热力学条件 Δ 满足 Woodward–Hoffmann [4πs + 2πs] 对称性允许',
      });
    } else {
      const m = MECHANISM_KNOWLEDGE_BASE.photo_2_2;
      const barrier = Math.max(20, m.typicalDeltaHKj - (T * m.typicalDeltaSJ) / 1000);
      candidates.push({
        mech: m,
        barrierKj: barrier,
        productSmiles: 'C=CC1CCC1',
        productName: '乙烯基环丁烷 (光化学 [2+2])',
        note: '光照 hν 激发 π→π* 反转前线轨道对称性：[2+2] 转为允许，[4+2] 转为禁阻',
      });
    }
  } else if (profile.hasAlkene && !profile.hasAromaticRing) {
    if (conditions.energyMode === 'photochemical') {
      const m = MECHANISM_KNOWLEDGE_BASE.photo_2_2;
      const barrier = Math.max(20, m.typicalDeltaHKj - (T * m.typicalDeltaSJ) / 1000);
      candidates.push({
        mech: m,
        barrierKj: barrier,
        productSmiles: 'C1CCC1',
        productName: '环丁烷二聚/加合物 (hν [2+2])',
        note: '紫外光照 hν 触发 [2πs + 2πs] 激发态环加成',
      });
    }
    if (hasElectrophileAcid || hasHalogen) {
      const m = MECHANISM_KNOWLEDGE_BASE.alkene_add;
      const barrier = Math.max(25, m.typicalDeltaHKj - (T * m.typicalDeltaSJ) / 1000);
      candidates.push({
        mech: m,
        barrierKj: barrier,
        productSmiles: hasHalogen ? 'BrC1CCCCC1Br' : 'BrC1CCCCC1',
        productName: hasHalogen ? '邻二溴代反式加成产物' : '溴代烷烃 (马氏亲电加成)',
        note: hasHalogen ? '经环状溴鎓离子实现严格反式加成' : '经碳正离子按马氏规则加成',
      });
    }
  }

  // 3. Aromatic SEAr
  if (profile.hasAromaticRing && (hasHalogen || /hno3|硝酸|alcl3|accl|酰氯/i.test(rawLower))) {
    const m = MECHANISM_KNOWLEDGE_BASE.se_ar;
    const barrier = Math.max(35, m.typicalDeltaHKj - (T * m.typicalDeltaSJ) / 1000);
    candidates.push({
      mech: m,
      barrierKj: barrier,
      productSmiles: /hno3|硝酸/i.test(rawLower) ? 'O=[N+]([O-])c1ccccc1' : 'Brc1ccccc1',
      productName: /hno3|硝酸/i.test(rawLower) ? '硝基芳烃 (SₑAr 硝化)' : '溴代芳烃 (SₑAr 卤代)',
      note: '经 Wheland σ-络合物后脱质子恢复 6π 芳香性',
    });
  }

  // 4. Acyl Halide -> Nucleophilic Acyl Substitution
  if (profile.hasAcylHalide && (isStrongBase || isWeakNucProtic || /nh3|胺|醇|水|etoh|meoh/i.test(rawLower))) {
    const m = MECHANISM_KNOWLEDGE_BASE.acyl_sub;
    const barrier = Math.max(25, m.typicalDeltaHKj - (T * m.typicalDeltaSJ) / 1000);
    candidates.push({
      mech: m,
      barrierKj: barrier,
      productSmiles: /etoh|乙醇/i.test(rawLower) ? 'CC(=O)OCC' : 'CC(=O)O',
      productName: /etoh|乙醇/i.test(rawLower) ? '乙酸乙酯 (酰基醇解)' : '羧酸 / 羧酸盐 (酰氯水解)',
      note: '亲核试剂沿 107° Bürgi–Dunitz 角进攻，经四面体中间体逐出 Cl⁻',
    });
  } else if (profile.hasCarbonyl && hasHydride) {
    const m = MECHANISM_KNOWLEDGE_BASE.carbonyl_add;
    const barrier = Math.max(25, m.typicalDeltaHKj - (T * m.typicalDeltaSJ) / 1000);
    candidates.push({
      mech: m,
      barrierKj: barrier,
      productSmiles: 'CC(O)C',
      productName: '二级醇 (羰基氢负离子还原)',
      note: '氢负离子沿 107° 进攻羰基 π* LUMO',
    });
  }

  // 5. Acid-Base fast proton transfer
  if (profile.hasAcidicOH && isStrongBase) {
    const m = MECHANISM_KNOWLEDGE_BASE.acid_base;
    const barrier = Math.max(12, m.typicalDeltaHKj - (T * m.typicalDeltaSJ) / 1000);
    candidates.push({
      mech: m,
      barrierKj: barrier,
      productSmiles: 'CC(=O)[O-]',
      productName: '共轭碱羧酸根 (瞬时质子转移)',
      note: '酸碱质子转移活化能极低，动力学上压倒其他碳骨架反应',
    });
  }

  // Compute Eyring rate constants & Curtin-Hammett Boltzmann branching ratios
  const rawRates = candidates.map((c) => KB_OVER_H * T * Math.exp((-c.barrierKj * 1000) / (R_GAS * T)));
  const minBarrier = candidates.length > 0 ? Math.min(...candidates.map((c) => c.barrierKj)) : 0;
  const relWeights = candidates.map((c) => Math.exp((-(c.barrierKj - minBarrier) * 1000) / (R_GAS * T)));
  const totalW = relWeights.reduce((s, w) => s + w, 0) || 1;

  const pathways: SandboxPathwayOutcome[] = candidates
    .map((c, i) => ({
      mechanism: c.mech,
      deltaGBarrierKj: Number(c.barrierKj.toFixed(1)),
      rateConstantS: rawRates[i],
      branchingPercent: Number(((relWeights[i] / totalW) * 100).toFixed(1)),
      predictedProductSmiles: c.productSmiles,
      predictedProductName: c.productName,
      conditionNote: c.note,
      energyProfile: scaleEnergyProfile(c.mech.energyProfile, c.barrierKj),
    }))
    .sort((a, b) => b.branchingPercent - a.branchingPercent);

  // 危险性分级仅作安全提示，不阻止正常推演或离线 AI 预测
  const recommendOfflineAi = pathways.length === 0 || profile.isComplexMultiFunctional;
  const aiRecommendationReason =
    pathways.length === 0
      ? '当前底物与试剂组合超出经典教科书模板范围，建议一键调用本地离线开源模型 ReactionT5v2-forward 进行通用产物预测。'
      : profile.isComplexMultiFunctional
        ? '检测到多官能团复杂杂环/芳环体系，存在多中心选择性竞争，建议叠加本地离线 ReactionT5v2-forward 交叉验证区域选择性。'
        : null;

  return {
    substrateSummary: profile.features.join(' · '),
    detectedFeatures: profile.features,
    reagentConflicts,
    pathways,
    recommendOfflineAi,
    aiRecommendationReason,
  };
}
