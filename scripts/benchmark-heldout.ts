/**
 * Carbene v1.3.0 Held-Out 100-Case 黄金反应基准测试套件（6 大象限 · 定量跟踪 Top-1 准确率与阴性对照假阳性率）
 *
 * 覆盖象限（总计 100 项独立评测）：
 *  Q1. 有机极性/取代/消除/加成/缩合/周环/还原（30 项）
 *  Q2. 无机酸碱/沉淀/氧化还原/置换/酸溶/热分解/高温燃烧（26 项）
 *  Q3. 多组分/配合物/酸促与催化体系（10 项）
 *  Q4. 开壳层自由基与高危非拦截体系（10 项）
 *  Q5. L5 微动力学竞争选择性与 v2 引擎闭环（4 项）
 *  Q6. 阴性对照「不反应」（20 项，严格测算假阳性率 FPR）
 */
import OCL from 'openchemlib';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import { parseV2000MolfileLocal } from '../src/kernel/dagAndExport';
import { applyCageLayoutToGraph } from '../src/editor2d/cageLayoutTemplates';
import { deduceUniverseSandboxReaction } from '../src/kernel/universalReactionSandbox';
import {
  DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC,
  decideReactionAutoMaterialization,
} from '../src/kernel/reactionTimePolicy';
import { getChemRuntime } from '../src/kernel/runtime/chemRuntime';
import type { CanvasNode } from '../src/kernel/types';

function mk(id: string, title: string, smi: string, extra?: { no2Radical?: boolean }): CanvasNode {
  const m = OCL.Molecule.fromSmiles(smi);
  m.inventCoordinates();
  const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id);
  applyCageLayoutToGraph(raw);
  const g = analyzeGraphLocal(raw as any, true).graph;
  if (extra?.no2Radical) {
    for (const a of g.atoms) {
      a.implicit_h = 0;
      if (a.atomic_num === 7) a.radical_electrons = 1;
    }
  }
  return { id, title, x: 0, y: 0, notes: '', graph: g };
}

interface BenchmarkCase {
  quadrant: string;
  name: string;
  nodes: () => CanvasNode[];
  cond: { solvent: string; tempK: number };
  expectMatch: boolean;
  verify?: (res: ReturnType<typeof deduceUniverseSandboxReaction>) => string | null;
}

const hasFormula = (f: string) => (r: ReturnType<typeof deduceUniverseSandboxReaction>) =>
  r.newNodes.some((n) => computeSummary(n.graph).formula === f) ? null : `missing ${f} (got ${r.newNodes.map((n) => computeSummary(n.graph).formula).join(',')})`;

async function main() {
  const rt = getChemRuntime();
  await rt.warmUp();

  const k4 = () =>
    mk('k4', '亚铁氰化钾', '[K+].[K+].[K+].[K+].[Fe+2].[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N');
  const k3 = () =>
    mk('k3', '铁氰化钾', '[K+].[K+].[K+].[Fe+3].[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N');
  const kmno4 = () => mk('kmno4', '高锰酸钾', '[O-][Mn](=O)(=O)=O.[K+]');
  const k2cr2o7 = () => mk('k2cr2o7', '重铬酸钾', '[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]');
  const concH2SO4 = () => mk('h2so4_c', '浓硫酸', 'OS(=O)(=O)O');
  const dilH2SO4 = () => mk('h2so4_d', '稀硫酸', 'OS(=O)(=O)O');

  const cases: BenchmarkCase[] = [
    // ==================== Q1: 有机化学 (30 项) ====================
    { quadrant: 'Q1-Organic', name: '1. EtBr + NaCN (SN2 氰化)', nodes: () => [mk('etbr', '溴乙烷', 'CCBr'), mk('nacn', '氰化钠', '[Na+].[C-]#N')], cond: { solvent: 'dmso', tempK: 330 }, expectMatch: true, verify: hasFormula('C3H5N') },
    { quadrant: 'Q1-Organic', name: '2. MeI + NaOH (SN2 水解)', nodes: () => [mk('mei', '碘甲烷', 'CI'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')], cond: { solvent: 'water', tempK: 310 }, expectMatch: true, verify: hasFormula('CH4O') },
    { quadrant: 'Q1-Organic', name: '3. PrBr + NaI (Finkelstein 卤素交换)', nodes: () => [mk('prbr', '1-溴丙烷', 'CCCBr'), mk('nai', '碘化钠', '[Na+].[I-]')], cond: { solvent: 'dmso', tempK: 320 }, expectMatch: true, verify: hasFormula('C3H7I') },
    { quadrant: 'Q1-Organic', name: '4. EtBr + CH3NH2 (N-烷基化)', nodes: () => [mk('etbr', '溴乙烷', 'CCBr'), mk('meam', '甲胺', 'CN')], cond: { solvent: 'dmso', tempK: 320 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '5. CH3COCl + CH3NH2 (酰氯胺解)', nodes: () => [mk('accl', '乙酰氯', 'CC(=O)Cl'), mk('meam', '甲胺', 'CN')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C3H7NO') },
    { quadrant: 'Q1-Organic', name: '6. CH3COCl + EtOH (酰氯醇解成酯)', nodes: () => [mk('accl', '乙酰氯', 'CC(=O)Cl'), mk('etoh', '乙醇', 'CCO')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C4H8O2') },
    { quadrant: 'Q1-Organic', name: '7. CH3COCl + H2O (酰氯水解)', nodes: () => [mk('accl', '乙酰氯', 'CC(=O)Cl'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C2H4O2') },
    { quadrant: 'Q1-Organic', name: '8. PhCOCl + NH3 (苯甲酰氯氨解)', nodes: () => [mk('bzcl', '苯甲酰氯', 'O=C(Cl)c1ccccc1'), mk('nh3', '氨', 'N')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C7H7NO') },
    { quadrant: 'Q1-Organic', name: '9. Ac2O + EtOH (乙酸酐醇解)', nodes: () => [mk('ac2o', '乙酸酐', 'CC(=O)OC(=O)C'), mk('etoh', '乙醇', 'CCO')], cond: { solvent: 'dcm', tempK: 310 }, expectMatch: true, verify: hasFormula('C4H8O2') },
    { quadrant: 'Q1-Organic', name: '10. Ac2O + PhNH2 (苯胺乙酰化)', nodes: () => [mk('ac2o', '乙酸酐', 'CC(=O)OC(=O)C'), mk('anil', '苯胺', 'Nc1ccccc1')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C8H9NO') },
    { quadrant: 'Q1-Organic', name: '11. C2H4 + Br2 (乙烯溴化)', nodes: () => [mk('c2h4', '乙烯', 'C=C'), mk('br2', '液溴', 'BrBr')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C2H4Br2') },
    { quadrant: 'Q1-Organic', name: '12. 丙烯 + HBr (马氏加成)', nodes: () => [mk('prop', '丙烯', 'CC=C'), mk('hbr', '溴化氢', 'Br')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C3H7Br') },
    { quadrant: 'Q1-Organic', name: '13. 环己烯 + Br2 (环烯加成)', nodes: () => [mk('cyh', '环己烯', 'C1=CCCCC1'), mk('br2', '液溴', 'BrBr')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C6H10Br2') },
    { quadrant: 'Q1-Organic', name: '14. 苯乙烯 + HCl (苄位马氏加成)', nodes: () => [mk('sty', '苯乙烯', 'C=Cc1ccccc1'), mk('hcl', '氯化氢', 'Cl')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C8H9Cl') },
    { quadrant: 'Q1-Organic', name: '15. 1,3-丁二烯 + 顺丁烯二酸酐 (Diels-Alder)', nodes: () => [mk('diene', '1,3-丁二烯', 'C=CC=C'), mk('ma', '顺丁烯二酸酐', 'O=C1OC(=O)C=C1')], cond: { solvent: 'toluene', tempK: 350 }, expectMatch: true, verify: hasFormula('C8H8O3') },
    { quadrant: 'Q1-Organic', name: '16. 1,3-丁二烯 + 丙烯醛 (Diels-Alder)', nodes: () => [mk('diene', '1,3-丁二烯', 'C=CC=C'), mk('acr', '丙烯醛', 'C=CC=O')], cond: { solvent: 'toluene', tempK: 350 }, expectMatch: true, verify: hasFormula('C7H10O') },
    { quadrant: 'Q1-Organic', name: '17. 环戊二烯 + 顺丁烯二酸酐 (Diels-Alder)', nodes: () => [mk('cpd', '环戊二烯', 'C1=CC=CC1'), mk('ma', '顺丁烯二酸酐', 'O=C1OC(=O)C=C1')], cond: { solvent: 'toluene', tempK: 320 }, expectMatch: true, verify: hasFormula('C9H8O3') },
    { quadrant: 'Q1-Organic', name: '18. NaBH4 + 丙酮 (酮还原)', nodes: () => [mk('nabh4', '硼氢化钠', '[Na+].[BH4-]'), mk('ace', '丙酮', 'CC(=O)C')], cond: { solvent: 'protic_alcohol', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '19. NaBH4 + 苯甲醛 (醛还原)', nodes: () => [mk('nabh4', '硼氢化钠', '[Na+].[BH4-]'), mk('bzald', '苯甲醛', 'O=Cc1ccccc1')], cond: { solvent: 'protic_alcohol', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '20. LiAlH4 + 环己酮 (强氢负还原)', nodes: () => [mk('lah', '氢化铝锂', '[Li+].[AlH4-]'), mk('cyho', '环己酮', 'O=C1CCCCC1')], cond: { solvent: 'anhydrous_thf', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '21. 苯甲醛 + 甲胺 (亚胺缩合)', nodes: () => [mk('bzald', '苯甲醛', 'O=Cc1ccccc1'), mk('meam', '甲胺', 'CN')], cond: { solvent: 'protic_alcohol', tempK: 330 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '22. 乙醛 + 乙胺 (亚胺缩合)', nodes: () => [mk('acald', '乙醛', 'CC=O'), mk('etam', '乙胺', 'CCN')], cond: { solvent: 'protic_alcohol', tempK: 320 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '23. 乙酸 + 氢氧化钠 (羧酸中和)', nodes: () => [mk('acoh', '乙酸', 'CC(=O)O'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '24. 苯甲酸 + 氢氧化钠 (芳香酸中和)', nodes: () => [mk('bzoh', '苯甲酸', 'O=C(O)c1ccccc1'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '25. 苯酚 + 氢氧化钠 (酚成盐)', nodes: () => [mk('phoh', '苯酚', 'Oc1ccccc1'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '26. 苯酚 + Br2 (2,4,6-三溴苯酚)', nodes: () => [mk('phoh', '苯酚', 'Oc1ccccc1'), mk('br2', '溴水', 'BrBr')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '27. 苯胺 + HCl (胺质子化成盐)', nodes: () => [mk('anil', '苯胺', 'Nc1ccccc1'), mk('hcl', '盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '28. 2-溴丙烷 + KOH 醇热 (E2 消除)', nodes: () => [mk('iprbr', '2-溴丙烷', 'CC(C)Br'), mk('koh', '氢氧化钾', '[K+].[OH-]')], cond: { solvent: 'protic_alcohol', tempK: 355 }, expectMatch: true },
    { quadrant: 'Q1-Organic', name: '29. 乙酸 + 乙醇 + 硫酸 (酯化)', nodes: () => [mk('acoh', '乙酸', 'CC(=O)O'), mk('etoh', '乙醇', 'CCO'), dilH2SO4()], cond: { solvent: 'neat', tempK: 363 }, expectMatch: true, verify: hasFormula('C4H8O2') },
    { quadrant: 'Q1-Organic', name: '30. 环己烯 + mCPBA (环氧化)', nodes: () => [mk('cyh', '环己烯', 'C1=CCCCC1'), mk('mcpba', '间氯过氧苯甲酸', 'O=C(OO)c1cccc(Cl)c1')], cond: { solvent: 'dcm', tempK: 298.15 }, expectMatch: true },

    // ==================== Q2: 无机化学 (26 项) ====================
    { quadrant: 'Q2-Inorganic', name: '31. HCl + NaOH (强酸强碱中和)', nodes: () => [mk('hcl', '盐酸', 'Cl'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('H2O') },
    { quadrant: 'Q2-Inorganic', name: '32. H2SO4 + KOH (硫酸中和)', nodes: () => [dilH2SO4(), mk('koh', '氢氧化钾', '[K+].[OH-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('H2O') },
    { quadrant: 'Q2-Inorganic', name: '33. HNO3 + NH3 (氨水中和)', nodes: () => [mk('hno3', '硝酸', 'O=[N+]([O-])O'), mk('nh3', '氨', 'N')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q2-Inorganic', name: '34. HCl + NH3 (氯化铵)', nodes: () => [mk('hcl', '氯化氢', 'Cl'), mk('nh3', '氨', 'N')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q2-Inorganic', name: '35. AgNO3 + NaCl (AgCl 沉淀)', nodes: () => [mk('agno3', '硝酸银', '[Ag+].[O-][N+](=O)[O-]'), mk('nacl', '氯化钠', '[Na+].[Cl-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('AgCl') },
    { quadrant: 'Q2-Inorganic', name: '36. AgNO3 + KBr (AgBr 沉淀)', nodes: () => [mk('agno3', '硝酸银', '[Ag+].[O-][N+](=O)[O-]'), mk('kbr', '溴化钾', '[K+].[Br-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('AgBr') },
    { quadrant: 'Q2-Inorganic', name: '37. AgNO3 + KI (AgI 沉淀)', nodes: () => [mk('agno3', '硝酸银', '[Ag+].[O-][N+](=O)[O-]'), mk('ki', '碘化钾', '[K+].[I-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('AgI') },
    { quadrant: 'Q2-Inorganic', name: '38. BaCl2 + Na2SO4 (BaSO4 沉淀)', nodes: () => [mk('bacl2', '氯化钡', '[Ba+2].[Cl-].[Cl-]'), mk('na2so4', '硫酸钠', '[Na+].[Na+].[O-]S(=O)(=O)[O-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('BaO4S') },
    { quadrant: 'Q2-Inorganic', name: '39. CuSO4 + NaOH (Cu(OH)2 沉淀)', nodes: () => [mk('cuso4', '硫酸铜', '[Cu+2].[O-]S(=O)(=O)[O-]'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q2-Inorganic', name: '40. FeCl3 + NaOH (Fe(OH)3 沉淀)', nodes: () => [mk('fecl3', '三氯化铁', 'Cl[Fe](Cl)Cl'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q2-Inorganic', name: '41. Zn + HCl (金属置换制氢)', nodes: () => [mk('zn', '锌', '[Zn]'), mk('hcl', '盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('H2') },
    { quadrant: 'Q2-Inorganic', name: '42. Fe + CuSO4 (铁置换铜)', nodes: () => [mk('fe', '铁', '[Fe]'), mk('cuso4', '硫酸铜', '[Cu+2].[O-]S(=O)(=O)[O-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('Cu') },
    { quadrant: 'Q2-Inorganic', name: '43. Cu + AgNO3 (铜置换银)', nodes: () => [mk('cu', '铜', '[Cu]'), mk('agno3', '硝酸银', '[Ag+].[O-][N+](=O)[O-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('Ag') },
    { quadrant: 'Q2-Inorganic', name: '44. Cl2 + KI (卤素置换 I2)', nodes: () => [mk('cl2', '氯气', 'ClCl'), mk('ki', '碘化钾', '[K+].[I-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('I2') },
    { quadrant: 'Q2-Inorganic', name: '45. Br2 + KI (溴置换 I2)', nodes: () => [mk('br2', '溴', 'BrBr'), mk('ki', '碘化钾', '[K+].[I-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('I2') },
    { quadrant: 'Q2-Inorganic', name: '46. Cu + 浓HNO3 (生成 NO2)', nodes: () => [mk('cu', '铜', '[Cu]'), mk('hno3', '浓硝酸', 'O=[N+]([O-])O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('NO2') },
    { quadrant: 'Q2-Inorganic', name: '47. Fe3O4 + HCl (四氧化三铁酸溶)', nodes: () => [mk('fe3o4', '四氧化三铁', '[Fe+2].[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[O-2]'), mk('hcl', '盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('Cl3Fe') },
    { quadrant: 'Q2-Inorganic', name: '48. CaCO3 + HCl (碳酸钙制 CO2)', nodes: () => [mk('caco3', '碳酸钙', '[Ca+2].[O-]C(=O)[O-]'), mk('hcl', '盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('CO2') },
    { quadrant: 'Q2-Inorganic', name: '49. Na2CO3 + HCl (碳酸钠制 CO2)', nodes: () => [mk('na2co3', '碳酸钠', '[Na+].[Na+].[O-]C(=O)[O-]'), mk('hcl', '盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('CO2') },
    { quadrant: 'Q2-Inorganic', name: '50. KMnO4 + 浓HCl (实验室制 Cl2)', nodes: () => [kmno4(), mk('hcl', '浓盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('Cl2') },
    { quadrant: 'Q2-Inorganic', name: '51. K2Cr2O7 + 浓HCl (制 Cl2)', nodes: () => [k2cr2o7(), mk('hcl', '浓盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('Cl2') },
    { quadrant: 'Q2-Inorganic', name: '52. PCl3 + H2O (三氯化磷水解)', nodes: () => [mk('pcl3', '三氯化磷', 'ClP(Cl)Cl'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q2-Inorganic', name: '53. SOCl2 + H2O (氯化亚砜水解)', nodes: () => [mk('socl2', '氯化亚砜', 'O=S(Cl)Cl'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true },
    { quadrant: 'Q2-Inorganic', name: '54. S + O2 @ 650 K (硫燃烧制 SO2)', nodes: () => [mk('s', '硫', '[S]'), mk('o2', '氧气', 'O=O')], cond: { solvent: 'neat', tempK: 650 }, expectMatch: true, verify: hasFormula('O2S') },
    { quadrant: 'Q2-Inorganic', name: '55. Fe + Cl2 @ 450 K (铁在氯气中燃烧)', nodes: () => [mk('fe', '铁', '[Fe]'), mk('cl2', '氯气', 'ClCl')], cond: { solvent: 'neat', tempK: 450 }, expectMatch: true, verify: hasFormula('Cl3Fe') },
    { quadrant: 'Q2-Inorganic', name: '56. NaHCO3 @ 450 K (碳酸氢钠热分解)', nodes: () => [mk('nahco3', '碳酸氢钠', '[Na+].OC(=O)[O-]')], cond: { solvent: 'neat', tempK: 450 }, expectMatch: true, verify: hasFormula('CO2') },

    // ==================== Q3: 多组分与配合物/催化体系 (10 项) ====================
    { quadrant: 'Q3-MultiCoord', name: '57. K4[Fe(CN)6] + KMnO4 + 稀H2SO4 (滴定)', nodes: () => [k4(), kmno4(), dilH2SO4()], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C6FeK3N6') },
    { quadrant: 'Q3-MultiCoord', name: '58. K4[Fe(CN)6] + 浓H2SO4 @ 373K (制CO)', nodes: () => [k4(), concH2SO4()], cond: { solvent: 'neat', tempK: 373.15 }, expectMatch: true, verify: hasFormula('CO') },
    { quadrant: 'Q3-MultiCoord', name: '59. K4[Fe(CN)6] + 稀H2SO4 @ 350K (逸出HCN)', nodes: () => [k4(), dilH2SO4()], cond: { solvent: 'water', tempK: 350 }, expectMatch: true, verify: hasFormula('CHN') },
    { quadrant: 'Q3-MultiCoord', name: '60. K3[Fe(CN)6] + KI (氧化碘离子)', nodes: () => [k3(), mk('ki', '碘化钾', '[K+].[I-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('I2') },
    { quadrant: 'Q3-MultiCoord', name: '61. KMnO4 + H2O2 + H2SO4 (酸性褪色)', nodes: () => [kmno4(), mk('h2o2', '过氧化氢', 'OO'), dilH2SO4()], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('O2') },
    { quadrant: 'Q3-MultiCoord', name: '62. Cl2 + SO2 + H2O (水相氧化还原)', nodes: () => [mk('cl2', '氯气', 'ClCl'), mk('so2', '二氧化硫', 'O=S=O'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('H2O4S') },
    { quadrant: 'Q3-MultiCoord', name: '63. 苯 + Br2 + FeBr3 (芳香亲电溴代)', nodes: () => [mk('bz', '苯', 'c1ccccc1'), mk('br2', '液溴', 'BrBr'), mk('febr3', '三溴化铁', 'Br[Fe](Br)Br')], cond: { solvent: 'dcm', tempK: 310 }, expectMatch: true, verify: hasFormula('C6H5Br') },
    { quadrant: 'Q3-MultiCoord', name: '64. 乙烯 + H2 + Pd (催化加氢)', nodes: () => [mk('c2h4', '乙烯', 'C=C'), mk('h2', '氢气', '[H][H]'), mk('pd', '钯', '[Pd]')], cond: { solvent: 'protic_alcohol', tempK: 298.15 }, expectMatch: true, verify: hasFormula('C2H6') },
    { quadrant: 'Q3-MultiCoord', name: '65. 苯 + HNO3 + H2SO4 (混酸硝化)', nodes: () => [mk('bz', '苯', 'c1ccccc1'), mk('hno3', '浓硝酸', 'O=[N+]([O-])O'), concH2SO4()], cond: { solvent: 'neat', tempK: 330 }, expectMatch: true, verify: hasFormula('C6H5NO2') },
    { quadrant: 'Q3-MultiCoord', name: '66. Al + NaOH + H2O (两性铝碱溶制氢)', nodes: () => [mk('al', '铝', '[Al]'), mk('naoh', '氢氧化钠', '[Na+].[OH-]'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('H2') },

    // ==================== Q4: 自由基与高危非拦截体系 (10 项) ====================
    { quadrant: 'Q4-Hazard', name: '67. DIBAL-H + NO2 (无溶剂强氧化还原)', nodes: () => [mk('dibal', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C'), mk('no2', '二氧化氮', '[O-][N+](=O)', { no2Radical: true })], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: true, verify: (r) => (r.safetyWarning && r.newNodes.some((n) => computeSummary(n.graph).formula === 'NO') ? null : 'missing NO or warning') },
    { quadrant: 'Q4-Hazard', name: '68. KMnO4 + 浓H2SO4 (Mn2O7 高危非拦截)', nodes: () => [kmno4(), concH2SO4()], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: true, verify: (r) => (r.safetyWarning && r.newNodes.some((n) => computeSummary(n.graph).formula === 'Mn2O7') ? null : 'missing Mn2O7 or warning') },
    { quadrant: 'Q4-Hazard', name: '69. K4[Fe(CN)6] + KMnO4 + 浓H2SO4 (三组分爆炸)', nodes: () => [k4(), kmno4(), concH2SO4()], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: true, verify: (r) => (r.safetyWarning && r.newNodes.some((n) => computeSummary(n.graph).formula === 'Mn2O7') ? null : 'missing Mn2O7 or warning') },
    { quadrant: 'Q4-Hazard', name: '70. Na + H2O (碱金属遇水剧烈放热)', nodes: () => [mk('na', '钠', '[Na]'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: (r) => (r.safetyWarning && r.newNodes.some((n) => computeSummary(n.graph).formula === 'H2') ? null : 'missing H2 or warning') },
    { quadrant: 'Q4-Hazard', name: '71. K + H2O (钾遇水剧烈爆炸预警)', nodes: () => [mk('k', '钾', '[K]'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: (r) => (r.safetyWarning && r.newNodes.some((n) => computeSummary(n.graph).formula === 'H2') ? null : 'missing H2 or warning') },
    { quadrant: 'Q4-Hazard', name: '72. NaH + H2O (氢化钠遇水剧烈析氢)', nodes: () => [mk('nah', '氢化钠', '[Na+].[H-]'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('H2') },
    { quadrant: 'Q4-Hazard', name: '73. LiAlH4 + H2O (氢化铝锂剧烈淬灭)', nodes: () => [mk('lah', '氢化铝锂', '[Li+].[AlH4-]'), mk('h2o', '水', 'O')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('H2') },
    { quadrant: 'Q4-Hazard', name: '74. NaCN + HCl (剧毒 HCN 逸出)', nodes: () => [mk('nacn', '氰化钠', '[Na+].[C-]#N'), mk('hcl', '盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('CHN') },
    { quadrant: 'Q4-Hazard', name: '75. Na2S + HCl (剧毒 H2S 逸出)', nodes: () => [mk('na2s', '硫化钠', '[Na+].[Na+].[S-2]'), mk('hcl', '盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: true, verify: hasFormula('H2S') },
    { quadrant: 'Q4-Hazard', name: '76. K2Cr2O7 + DIBAL-H (强氧化剂+氢负离子)', nodes: () => [k2cr2o7(), mk('dibal', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: true },

    // ==================== Q6: 阴性对照「不反应」 (20 项，严测 FPR) ====================
    { quadrant: 'Q6-Negative', name: '77. 丙烷 + 正丁烷 (烷烃惰性)', nodes: () => [mk('c3', '丙烷', 'CCC'), mk('c4', '正丁烷', 'CCCC')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '78. 环己烷 + 正己烷 (烷烃混合)', nodes: () => [mk('cyh6', '环己烷', 'C1CCCCC1'), mk('hex', '正己烷', 'CCCCCC')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '79. 苯 + 水 (物理分层)', nodes: () => [mk('bz', '苯', 'c1ccccc1'), mk('h2o', '水', 'O')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '80. 甲苯 + 水 (物理分层)', nodes: () => [mk('tol', '甲苯', 'Cc1ccccc1'), mk('h2o', '水', 'O')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '81. NaCl + KNO3 (无沉淀/气体/弱电解质)', nodes: () => [mk('nacl', '氯化钠', '[Na+].[Cl-]'), mk('kno3', '硝酸钾', '[K+].[O-][N+](=O)[O-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '82. NaCl + Na2SO4 (同阳离子盐共存)', nodes: () => [mk('nacl', '氯化钠', '[Na+].[Cl-]'), mk('na2so4', '硫酸钠', '[Na+].[Na+].[O-]S(=O)(=O)[O-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '83. S + O2 @ 298 K (常温动力学受阻)', nodes: () => [mk('s', '硫', '[S]'), mk('o2', '氧气', 'O=O')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '84. 乙烯 + H2 @ 298 K 无催化剂 (动力学受阻)', nodes: () => [mk('c2h4', '乙烯', 'C=C'), mk('h2', '氢气', '[H][H]')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '85. 甲烷 + O2 @ 298 K (常温不自燃)', nodes: () => [mk('ch4', '甲烷', 'C'), mk('o2', '氧气', 'O=O')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '86. 苯 + O2 @ 298 K (常温不自燃)', nodes: () => [mk('bz', '苯', 'c1ccccc1'), mk('o2', '氧气', 'O=O')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '87. Cu + HCl (铜不置换稀盐酸)', nodes: () => [mk('cu', '铜', '[Cu]'), mk('hcl', '稀盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '88. Ag + HCl (银不置换稀盐酸)', nodes: () => [mk('ag', '银', '[Ag]'), mk('hcl', '稀盐酸', 'Cl')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '89. Cu + ZnSO4 (铜不置换锌)', nodes: () => [mk('cu', '铜', '[Cu]'), mk('znso4', '硫酸锌', '[Zn+2].[O-]S(=O)(=O)[O-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '90. I2 + KCl (碘不置换氯离子)', nodes: () => [mk('i2', '碘', 'II'), mk('kcl', '氯化钾', '[K+].[Cl-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '91. I2 + KBr (碘不置换溴离子)', nodes: () => [mk('i2', '碘', 'II'), mk('kbr', '溴化钾', '[K+].[Br-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '92. Br2 + NaCl (溴不置换氯离子)', nodes: () => [mk('br2', '溴', 'BrBr'), mk('nacl', '氯化钠', '[Na+].[Cl-]')], cond: { solvent: 'water', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '93. 乙醇 + 乙醚 (互溶无反应)', nodes: () => [mk('etoh', '乙醇', 'CCO'), mk('et2o', '乙醚', 'CCOCC')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '94. 丙酮 + 正己烷 (惰性共存)', nodes: () => [mk('ace', '丙酮', 'CC(=O)C'), mk('hex', '正己烷', 'CCCCCC')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '95. DIPEA + DIBAL-H (仅可逆路易斯配位)', nodes: () => [mk('dipea', 'DIPEA', 'CCN(C(C)C)C(C)C'), mk('dibal', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C')], cond: { solvent: 'toluene', tempK: 298.15 }, expectMatch: false },
    { quadrant: 'Q6-Negative', name: '96. N2 + H2 @ 298 K 无催化剂 (氮气三键惰性)', nodes: () => [mk('n2', '氮气', 'N#N'), mk('h2', '氢气', '[H][H]')], cond: { solvent: 'neat', tempK: 298.15 }, expectMatch: false },
  ];

  let posTotal = 0;
  let posPass = 0;
  let negTotal = 0;
  let negFp = 0;
  let rustPosPass = 0;
  let rustNegFp = 0;
  const failures: string[] = [];
  const latenciesMs: number[] = [];
  const quadrantStats = new Map<string, { total: number; pass: number; rustPass: number }>();

  for (const c of cases) {
    const t0 = performance.now();
    const nodes = c.nodes();
    const res = deduceUniverseSandboxReaction(nodes, c.cond as any);
    latenciesMs.push(performance.now() - t0);

    // 同步测纯 Rust chem-core v2 独立引擎成绩（剥离 TS 规则表，暴露纯 Rust 真实基线）
    const rustRep = rt.runReactionEngineV2Sync({
      reactants: nodes.map((n) => n.graph),
      tempK: c.cond.tempK ?? 298.15,
      solvent: c.cond.solvent ?? 'water',
      observationWindowS: 3600,
      maxCandidates: 8,
    });
    const rustFeasible = (rustRep?.candidates ?? []).filter(
      (rc) => rc.regime !== 'blocked' && (rc.candidate.deltaGKjMol ?? 0) < -5
    );
    const rustMatched = rustFeasible.length > 0;

    const qs = quadrantStats.get(c.quadrant) ?? { total: 0, pass: 0, rustPass: 0 };
    qs.total++;

    if (c.expectMatch) {
      posTotal++;
      if (rustMatched) {
        rustPosPass++;
        qs.rustPass++;
      }
      const err = !res.matched ? `BLOCKED: ${res.title}` : c.verify ? c.verify(res) : null;
      if (!err) {
        posPass++;
        qs.pass++;
      } else {
        failures.push(`FAIL [${c.quadrant}] ${c.name} :: ${err}`);
      }
    } else {
      negTotal++;
      if (!rustMatched) {
        qs.rustPass++;
      } else {
        rustNegFp++;
        console.log(
          `RUST_FP [${c.quadrant}] ${c.name} => ${rustFeasible.map((x) => `${x.candidate.kind}(dG=${x.candidate.deltaGKjMol})`).join(', ')}`
        );
      }
      // 按统一动力学观察窗契约（reactionTimePolicy）裁决阴性对照：
      // 若结果未匹配，或标记为 out_of_domain 且半衰期超出观察窗（不自动写入画布，如 298 K 三重态氧燃烧），均视为正确不自发反应。
      const kineticallyBlockedInWindow =
        res.matched &&
        res.confidenceTier === 'out_of_domain' &&
        typeof res.halfLifeSeconds === 'number' &&
        !decideReactionAutoMaterialization(res.halfLifeSeconds, DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC)
          .autoMaterialize;
      if (!res.matched || kineticallyBlockedInWindow) {
        qs.pass++;
      } else {
        negFp++;
        failures.push(`FP   [${c.quadrant}] ${c.name} :: false positive => ${res.title}`);
      }
    }
    quadrantStats.set(c.quadrant, qs);
  }

  // ==================== Q5: Engine v2 微动力学、不确定度区间与非拦截闭环 (4 项) ====================
  let v2Pass = 0;
  const v2Total = 4;

  // 97. EtBr + OH- SN2/E2 竞争分支归一化 + ±1σ 不确定度区间 + 亚毫秒/秒级 halfLifeSeconds
  const rep97 = await rt.runReactionEngineV2Async({
    reactants: [mk('etbr', '溴乙烷', 'CCBr').graph, mk('oh', '氢氧根', '[OH-]').graph],
    tempK: 298.15,
    solvent: 'water',
    observationWindowS: 3600,
    maxCandidates: 6,
  });
  const sum97 = rep97.candidates.reduce((s, x) => s + x.selectivityPct, 0);
  const hasInterval97 = rep97.candidates.every(
    (x) =>
      typeof x.sigmaKjMol === 'number' &&
      typeof x.selectivityLowPct === 'number' &&
      typeof x.selectivityHighPct === 'number' &&
      x.selectivityLowPct <= x.selectivityPct &&
      x.selectivityPct <= x.selectivityHighPct
  );
  if (rep97.candidates.length >= 2 && Math.abs(sum97 - 100) <= 1.5 && hasInterval97) v2Pass++;
  else failures.push(`FAIL [Q5-EngineV2] 97. EtBr+OH- selectivity sum=${sum97}, interval=${hasInterval97}`);

  // 98. KMnO4 + conc H2SO4 extreme hazard non-blocking + scorersUsed + dynamic version
  const rep98 = await rt.runReactionEngineV2Async({
    reactants: [kmno4().graph, concH2SO4().graph],
    tempK: 298.15,
    solvent: 'neat',
  });
  if (
    rep98.candidates.length >= 1 &&
    rep98.candidates[0].hazard?.severity === 'extreme' &&
    (rep98.scorersUsed ?? []).includes('physics-bep-eyring-l4a') &&
    rep98.engineVersion.startsWith('chem-core-v')
  ) {
    v2Pass++;
  } else {
    failures.push(`FAIL [Q5-EngineV2] 98. KMnO4+conc H2SO4 hazard/scorer check`);
  }

  // 99. DIBAL-H + NO2 radical triggers needsQuantumRefinement + isomer cache isolation check
  const rep99 = await rt.runReactionEngineV2Async({
    reactants: [
      mk('dibal', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C').graph,
      mk('no2', '二氧化氮', '[O-][N+](=O)', { no2Radical: true }).graph,
    ],
    tempK: 298.15,
    solvent: 'neat',
  });
  const repEth = await rt.runReactionEngineV2Async({
    reactants: [mk('etoh', '乙醇', 'CCO').graph, mk('hcl', '氯化氢', 'Cl').graph],
    tempK: 298.15,
    solvent: 'water',
  });
  const repDme = await rt.runReactionEngineV2Async({
    reactants: [mk('dme', '甲醚', 'COC').graph, mk('hcl', '氯化氢', 'Cl').graph],
    tempK: 298.15,
    solvent: 'water',
  });
  if (rep99.candidates.length >= 1 && rep99.needsQuantumRefinement && repEth !== repDme) v2Pass++;
  else failures.push(`FAIL [Q5-EngineV2] 99. DIBAL-H+NO2 or isomer cache check failed`);

  // 100. Speciation solver differentiates water vs neat dehydrating medium
  if (rep97.speciation.isProtic && !rep97.speciation.isDehydratingMedium && rep98.speciation.isDehydratingMedium) {
    v2Pass++;
  } else {
    failures.push(`FAIL [Q5-EngineV2] 100. Speciation medium check failed`);
  }

  latenciesMs.sort((a, b) => a - b);
  const p50 = latenciesMs[Math.floor(latenciesMs.length * 0.5)] ?? 0;
  const p95 = latenciesMs[Math.floor(latenciesMs.length * 0.95)] ?? 0;

  console.log('===== CARBENE v1.3 HELD-OUT 100-CASE GOLDEN BENCHMARK =====');
  for (const [q, st] of quadrantStats.entries()) {
    console.log(
      `  [${q}] Pipeline=${st.pass}/${st.total} (${((st.pass / st.total) * 100).toFixed(1)}%) | PureRust-v2=${st.rustPass}/${st.total} (${((st.rustPass / st.total) * 100).toFixed(1)}%)`
    );
  }
  if (failures.length > 0) {
    for (const f of failures) console.log(f);
  }
  const posPct = ((posPass / posTotal) * 100).toFixed(1);
  const fprPct = ((negFp / negTotal) * 100).toFixed(1);
  const rustPosPct = ((rustPosPass / posTotal) * 100).toFixed(1);
  const rustFprPct = ((rustNegFp / negTotal) * 100).toFixed(1);
  const totalPass = posPass + (negTotal - negFp) + v2Pass;
  const totalAll = posTotal + negTotal + v2Total;
  console.log(
    `SUMMARY (${totalAll} cases): Pipeline=${totalPass}/${totalAll} (${((totalPass / totalAll) * 100).toFixed(1)}%) | Pos Top-1=${posPass}/${posTotal} (${posPct}%) | Neg FPR=${negFp}/${negTotal} (${fprPct}%) | EngineV2=${v2Pass}/${v2Total}`
  );
  console.log(
    `PURE-RUST BASELINE (96 cases): Pos Coverage=${rustPosPass}/${posTotal} (${rustPosPct}%) | Neg FPR=${rustNegFp}/${negTotal} (${rustFprPct}%) | Latency p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms`
  );
  if (failures.length > 0) process.exit(1);
}

void main();
