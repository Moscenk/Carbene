import { ensureChemCoreWasm, estimatePhyschemWasmSync, parseSmilesWasmSync } from '../src/kernel/chemCoreWasm';
import { computeSummary } from '../src/kernel/localKernel';
import { deduceUniverseSandboxReaction, type SandboxReactionConditions } from '../src/kernel/universalReactionSandbox';
import { buildMechanismPlan } from '../src/kernel/mechanismStageBuilder';
import type { CanvasNode } from '../src/kernel/types';

interface ClaydenCase {
  id: number;
  chapter: string;
  name: string;
  reactants: Array<{ title: string; smiles: string }>;
  cond?: Partial<SandboxReactionConditions>;
  expectedFormulas: string[]; // 任意一个主产物分子式命中即算产物命中
  expectedProductName: string;
  expectedMechHint?: RegExp;
  refMpC?: number;
  refBpC?: number;
}

const CLAYDEN_CASES: ClaydenCase[] = [
  // Ch.6 羰基亲核加成与还原
  { id: 1, chapter: 'Ch.6', name: '丙酮 + NaBH₄ 还原', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '硼氢化钠', smiles: '[Na+].[BH4-]' }], cond: { solvent: 'protic_alcohol' }, expectedFormulas: ['C3H8O'], expectedProductName: '异丙醇 (C3H8O)', refBpC: 82.6 },
  { id: 2, chapter: 'Ch.6', name: '苯甲醛 + NaBH₄ 还原', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '硼氢化钠', smiles: '[Na+].[BH4-]' }], cond: { solvent: 'protic_alcohol' }, expectedFormulas: ['C7H8O'], expectedProductName: '苯甲醇 (C7H8O)', refBpC: 205.3 },
  { id: 3, chapter: 'Ch.6', name: '乙醛 + HCN 氰醇加成', reactants: [{ title: '乙醛', smiles: 'CC=O' }, { title: '氢氰酸', smiles: 'C#N' }], cond: { solvent: 'water' }, expectedFormulas: ['C3H5NO'], expectedProductName: '乳腈/氰醇 (C3H5NO)' },
  { id: 4, chapter: 'Ch.6', name: '丙酮 + MeMgBr 格氏加成', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '甲基溴化镁', smiles: 'C[Mg]Br' }], cond: { solvent: 'anhydrous_thf' }, expectedFormulas: ['C4H10O', 'C4H9BrMgO'], expectedProductName: '叔丁醇/镁盐 (C4H10O)', refMpC: 25.7, refBpC: 82.4 },
  { id: 5, chapter: 'Ch.6', name: '苯甲醛 + Ph₃P=CH₂ Wittig 烯化', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '亚甲基三苯基膦', smiles: 'C=[P](c1ccccc1)(c1ccccc1)c1ccccc1' }], cond: { solvent: 'anhydrous_thf' }, expectedFormulas: ['C8H8'], expectedProductName: '苯乙烯 (C8H8)', refBpC: 145.0 },
  // Ch.10 酰基亲核取代
  { id: 6, chapter: 'Ch.10', name: '乙酰氯 + 甲醇 醇解', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '甲醇', smiles: 'CO' }], expectedFormulas: ['C3H6O2'], expectedProductName: '乙酸甲酯 (C3H6O2)', refBpC: 56.9 },
  { id: 7, chapter: 'Ch.10', name: '乙酸酐 + 苯胺 酰化', reactants: [{ title: '乙酸酐', smiles: 'CC(=O)OC(=O)C' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectedFormulas: ['C8H9NO'], expectedProductName: '乙酰苯胺 (C8H9NO)', refMpC: 114.3 },
  { id: 8, chapter: 'Ch.10', name: '乙酸 + 乙醇 Fischer 酯化 (H₂SO₄)', reactants: [{ title: '乙酸', smiles: 'CC(=O)O' }, { title: '乙醇', smiles: 'CCO' }, { title: '硫酸', smiles: 'OS(=O)(=O)O' }], cond: { tempK: 350 }, expectedFormulas: ['C4H8O2'], expectedProductName: '乙酸乙酯 (C4H8O2)', refBpC: 77.1 },
  { id: 9, chapter: 'Ch.10', name: '乙酸乙酯 + NaOH 皂化水解', reactants: [{ title: '乙酸乙酯', smiles: 'CCOC(=O)C' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], cond: { solvent: 'water', tempK: 350 }, expectedFormulas: ['C2H6O'], expectedProductName: '乙醇 + 乙酸钠 (C2H6O)', refBpC: 78.4 },
  { id: 10, chapter: 'Ch.10', name: '苯甲酸甲酯 + LiAlH₄ 还原', reactants: [{ title: '苯甲酸甲酯', smiles: 'COC(=O)c1ccccc1' }, { title: '四氢铝锂', smiles: '[Li+].[AlH4-]' }], cond: { solvent: 'anhydrous_thf' }, expectedFormulas: ['C7H8O'], expectedProductName: '苯甲醇 (C7H8O)', refBpC: 205.3 },
  { id: 11, chapter: 'Ch.10', name: '乙酰氯 + 氨 氨解', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '氨', smiles: 'N' }], expectedFormulas: ['C2H5NO'], expectedProductName: '乙酰胺 (C2H5NO)', refMpC: 80.0 },
  // Ch.11 缩醛、亚胺、烯胺
  { id: 12, chapter: 'Ch.11', name: '苯甲醛 + 甲胺 亚胺缩合', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '甲胺', smiles: 'CN' }], expectedFormulas: ['C8H9N'], expectedProductName: 'N-甲基苯甲醛亚胺 (C8H9N)' },
  { id: 13, chapter: 'Ch.11', name: '环己酮 + 吡咯烷 烯胺合成', reactants: [{ title: '环己酮', smiles: 'O=C1CCCCC1' }, { title: '吡咯烷', smiles: 'C1CCNC1' }], cond: { tempK: 350 }, expectedFormulas: ['C10H17N'], expectedProductName: '环己烯基吡咯烷 (C10H17N)' },
  { id: 14, chapter: 'Ch.11', name: '丙酮 + 乙二醇 缩酮保护 (H⁺)', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '乙二醇', smiles: 'OCCO' }, { title: '硫酸', smiles: 'OS(=O)(=O)O' }], cond: { tempK: 350 }, expectedFormulas: ['C5H10O2'], expectedProductName: '2,2-二甲基-1,3-二氧戊环 (C5H10O2)' },
  // Ch.15 饱和碳亲核取代 (SN1/SN2)
  { id: 15, chapter: 'Ch.15', name: '溴乙烷 + NaOH (DMSO) SN2', reactants: [{ title: '溴乙烷', smiles: 'CCBr' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }, { title: 'DMSO', smiles: 'CS(=O)C' }], expectedFormulas: ['C2H6O'], expectedProductName: '乙醇 (C2H6O)', refBpC: 78.4 },
  { id: 16, chapter: 'Ch.15', name: '1-溴丁烷 + NaCN (DMSO) SN2', reactants: [{ title: '1-溴丁烷', smiles: 'CCCCBr' }, { title: '氰化钠', smiles: '[Na+].[C-]#N' }, { title: 'DMSO', smiles: 'CS(=O)C' }], expectedFormulas: ['C5H9N'], expectedProductName: '戊腈 (C5H9N)', refBpC: 141.0 },
  { id: 17, chapter: 'Ch.15', name: '1-溴丁烷 + NaI Finkelstein 卤素交换', reactants: [{ title: '1-溴丁烷', smiles: 'CCCCBr' }, { title: '碘化钠', smiles: '[Na+].[I-]' }], cond: { solvent: 'acetonitrile' }, expectedFormulas: ['C4H9I'], expectedProductName: '1-碘丁烷 (C4H9I)', refBpC: 130.5 },
  { id: 18, chapter: 'Ch.15', name: '叔丁基溴 + H₂O SN1 溶剂解', reactants: [{ title: '叔丁基溴', smiles: 'CC(C)(C)Br' }, { title: '水', smiles: 'O' }], expectedFormulas: ['C4H10O'], expectedProductName: '叔丁醇 (C4H10O)', refMpC: 25.7, refBpC: 82.4 },
  { id: 19, chapter: 'Ch.15', name: '苄溴 + 甲醇钠 Williamson 合成醚', reactants: [{ title: '苄溴', smiles: 'BrCc1ccccc1' }, { title: '甲醇钠', smiles: '[Na+].C[O-]' }], cond: { solvent: 'protic_alcohol' }, expectedFormulas: ['C8H10O'], expectedProductName: '苄基甲基醚 (C8H10O)' },
  // Ch.17 消除反应 (E1/E2)
  { id: 20, chapter: 'Ch.17', name: '2-溴丙烷 + KOH (醇相加热) E2', reactants: [{ title: '2-溴丙烷', smiles: 'CC(C)Br' }, { title: '氢氧化钾', smiles: '[K+].[OH-]' }], cond: { solvent: 'protic_alcohol', tempK: 350 }, expectedFormulas: ['C3H6'], expectedProductName: '丙烯 (C3H6)', refBpC: -47.6 },
  { id: 21, chapter: 'Ch.17', name: '叔丁基溴 + KOtBu E2 消除', reactants: [{ title: '叔丁基溴', smiles: 'CC(C)(C)Br' }, { title: '叔丁醇钾', smiles: '[K+].CC(C)(C)[O-]' }], cond: { tempK: 350 }, expectedFormulas: ['C4H8'], expectedProductName: '异丁烯 (C4H8)', refBpC: -6.9 },
  { id: 22, chapter: 'Ch.17', name: '环己醇 + 浓H₂SO₄ 脱水 E1', reactants: [{ title: '环己醇', smiles: 'OC1CCCCC1' }, { title: '硫酸', smiles: 'OS(=O)(=O)O' }], cond: { tempK: 420 }, expectedFormulas: ['C6H10'], expectedProductName: '环己烯 (C6H10)', refBpC: 83.0 },
  // Ch.19 烯烃亲电加成与氧化还原
  { id: 23, chapter: 'Ch.19', name: '丙烯 + HBr 马氏加成', reactants: [{ title: '丙烯', smiles: 'CC=C' }, { title: '溴化氢', smiles: 'Br' }], expectedFormulas: ['C3H7Br'], expectedProductName: '2-溴丙烷 (C3H7Br)', refBpC: 59.4 },
  { id: 24, chapter: 'Ch.19', name: '环己烯 + Br₂ 反式二溴加成', reactants: [{ title: '环己烯', smiles: 'C1CCC=CC1' }, { title: '液溴', smiles: 'BrBr' }, { title: 'DCM', smiles: 'ClCCl' }], expectedFormulas: ['C6H10Br2'], expectedProductName: '反-1,2-二溴环己烷 (C6H10Br2)' },
  { id: 25, chapter: 'Ch.19', name: '环己烯 + mCPBA 环氧化', reactants: [{ title: '环己烯', smiles: 'C1CCC=CC1' }, { title: '间氯过氧苯甲酸', smiles: 'O=C(OO)c1cccc(Cl)c1' }], cond: { solvent: 'dcm' }, expectedFormulas: ['C6H10O'], expectedProductName: '环氧环己烷 (C6H10O)', refBpC: 131.0 },
  { id: 26, chapter: 'Ch.19', name: '丙烯 + BH₃ 硼氢化', reactants: [{ title: '丙烯', smiles: 'CC=C' }, { title: '硼烷', smiles: 'B' }], cond: { solvent: 'anhydrous_thf' }, expectedFormulas: ['C3H9B', 'C9H21B', 'C3H8O'], expectedProductName: '丙基硼烷/三丙基硼 (C3H9B/C9H21B)' },
  { id: 27, chapter: 'Ch.19', name: '乙烯 + H₂ (Pd 催化加氢)', reactants: [{ title: '乙烯', smiles: 'C=C' }, { title: '氢气', smiles: '[H][H]' }, { title: '钯', smiles: '[Pd]' }], expectedFormulas: ['C2H6'], expectedProductName: '乙烷 (C2H6)', refBpC: -88.6 },
  { id: 28, chapter: 'Ch.19', name: '环己烯 + OsO₄ 顺式二羟基化', reactants: [{ title: '环己烯', smiles: 'C1CCC=CC1' }, { title: '四氧化锇', smiles: 'O=[Os](=O)(=O)=O' }], cond: { solvent: 'water' }, expectedFormulas: ['C6H12O2'], expectedProductName: '顺-1,2-环己二醇 (C6H12O2)' },
  // Ch.21 芳香亲电取代 (EAS)
  { id: 29, chapter: 'Ch.21', name: '苯 + Br₂ (FeBr₃) 溴代', reactants: [{ title: '苯', smiles: 'c1ccccc1' }, { title: '液溴', smiles: 'BrBr' }, { title: '三溴化铁', smiles: 'Br[Fe](Br)Br' }], expectedFormulas: ['C6H5Br'], expectedProductName: '溴苯 (C6H5Br)', refBpC: 156.0 },
  { id: 30, chapter: 'Ch.21', name: '苯 + 浓HNO₃ + 浓H₂SO₄ 硝化', reactants: [{ title: '苯', smiles: 'c1ccccc1' }, { title: '硝酸', smiles: 'O=[N+]([O-])O' }, { title: '硫酸', smiles: 'OS(=O)(=O)O' }], cond: { tempK: 330 }, expectedFormulas: ['C6H5NO2'], expectedProductName: '硝基苯 (C6H5NO2)', refBpC: 210.9 },
  { id: 31, chapter: 'Ch.21', name: '苯 + 乙酰氯 (AlCl₃) Friedel-Crafts 酰基化', reactants: [{ title: '苯', smiles: 'c1ccccc1' }, { title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '三氯化铝', smiles: 'Cl[Al](Cl)Cl' }], expectedFormulas: ['C8H8O'], expectedProductName: '苯乙酮 (C8H8O)', refMpC: 20.0, refBpC: 202.0 },
  { id: 32, chapter: 'Ch.21', name: '甲苯 + 浓HNO₃ + 浓H₂SO₄ 硝化', reactants: [{ title: '甲苯', smiles: 'Cc1ccccc1' }, { title: '硝酸', smiles: 'O=[N+]([O-])O' }, { title: '硫酸', smiles: 'OS(=O)(=O)O' }], cond: { tempK: 320 }, expectedFormulas: ['C7H7NO2'], expectedProductName: '硝基甲苯 (C7H7NO2)' },
  // Ch.22 芳香亲核取代 (SNAr)
  { id: 33, chapter: 'Ch.22', name: '2,4-二硝基氯苯 + 甲醇钠 SNAr', reactants: [{ title: '2,4-二硝基氯苯', smiles: 'Clc1ccc([N+](=O)[O-])cc1[N+](=O)[O-]' }, { title: '甲醇钠', smiles: '[Na+].C[O-]' }], cond: { solvent: 'protic_alcohol' }, expectedFormulas: ['C7H6N2O5'], expectedProductName: '2,4-二硝基苯甲醚 (C7H6N2O5)' },
  // Ch.23-27 烯醇负离子 / Aldol / Claisen / Michael
  { id: 34, chapter: 'Ch.26', name: '乙醛 + NaOH Aldol 羟醛缩合', reactants: [{ title: '乙醛', smiles: 'CC=O' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], cond: { solvent: 'water', tempK: 300 }, expectedFormulas: ['C4H8O2', 'C4H6O'], expectedProductName: '3-羟基丁醛/巴豆醛 (C4H8O2/C4H6O)' },
  { id: 35, chapter: 'Ch.26', name: '乙酸乙酯 + NaOEt Claisen 酯缩合', reactants: [{ title: '乙酸乙酯', smiles: 'CCOC(=O)C' }, { title: '乙醇钠', smiles: '[Na+].CC[O-]' }], cond: { solvent: 'protic_alcohol', tempK: 350 }, expectedFormulas: ['C6H10O3'], expectedProductName: '乙酰乙酸乙酯 (C6H10O3)', refBpC: 180.8 },
  { id: 36, chapter: 'Ch.27', name: '甲基乙烯基酮 + 丙二酸二乙酯 Michael 加成', reactants: [{ title: '甲基乙烯基酮', smiles: 'CC(=O)C=C' }, { title: '丙二酸二乙酯', smiles: 'CCOC(=O)CC(=O)OCC' }, { title: '乙醇钠', smiles: '[Na+].CC[O-]' }], cond: { solvent: 'protic_alcohol' }, expectedFormulas: ['C11H18O5'], expectedProductName: 'Michael 1,4-加成产物 (C11H18O5)' },
  // Ch.34 周环反应
  { id: 37, chapter: 'Ch.34', name: '1,3-丁二烯 + 马来酸酐 Diels-Alder', reactants: [{ title: '1,3-丁二烯', smiles: 'C=CC=C' }, { title: '马来酸酐', smiles: 'O=C1OC(=O)C=C1' }], cond: { tempK: 350 }, expectedFormulas: ['C8H8O3'], expectedProductName: '四氢苯酐 (C8H8O3)', refMpC: 103.0 },
  // Ch.36 重排反应
  { id: 38, chapter: 'Ch.36', name: '环己酮 + mCPBA Baeyer-Villiger 氧化重排', reactants: [{ title: '环己酮', smiles: 'O=C1CCCCC1' }, { title: '间氯过氧苯甲酸', smiles: 'O=C(OO)c1cccc(Cl)c1' }], cond: { solvent: 'dcm' }, expectedFormulas: ['C6H10O2'], expectedProductName: 'ε-己内酯 (C6H10O2)', refBpC: 235.0 },
  // Ch.37 自由基反应
  { id: 39, chapter: 'Ch.37', name: '甲烷 + Cl₂ (UV) 自由基氯代', reactants: [{ title: '甲烷', smiles: 'C' }, { title: '氯气', smiles: 'ClCl' }], cond: { lightMode: 'uv', wavelengthNm: 365 }, expectedFormulas: ['CH3Cl'], expectedProductName: '一氯甲烷 (CH3Cl)', refBpC: -24.2 },
  // Ch.40 金属有机偶联
  { id: 40, chapter: 'Ch.40', name: '溴苯 + 苯硼酸 (Pd/NaOH) Suzuki 偶联', reactants: [{ title: '溴苯', smiles: 'Brc1ccccc1' }, { title: '苯硼酸', smiles: 'OB(O)c1ccccc1' }, { title: '钯', smiles: '[Pd]' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], cond: { tempK: 350 }, expectedFormulas: ['C12H10'], expectedProductName: '联苯 (C12H10)', refMpC: 69.2, refBpC: 255.0 },
];

async function main() {
  await ensureChemCoreWasm();
  let passProd = 0;
  let passThermo = 0;
  let passMech = 0;
  let mpCount = 0, mpErrSum = 0;
  let bpCount = 0, bpErrSum = 0;

  const rows: Array<{
    id: number;
    chapter: string;
    name: string;
    prodOk: boolean;
    matched: boolean;
    gotFormulas: string;
    expectedProductName: string;
    title: string;
    deltaG: string;
    deltaGDagger: string;
    mechName: string;
    mechStages: number;
    mpBpStr: string;
  }> = [];

  for (const c of CLAYDEN_CASES) {
    const nodes: CanvasNode[] = c.reactants.map((r, idx) => {
      const g = parseSmilesWasmSync(r.smiles, `cl-${c.id}-${idx}`, true);
      if (!g) throw new Error(`Failed to parse SMILES for #${c.id} ${r.title}: ${r.smiles}`);
      return { id: `cl-${c.id}-${idx}`, title: r.title, x: idx * 200, y: 0, graph: g };
    });

    const res = deduceUniverseSandboxReaction(nodes, { tempK: 298.15, pressureBar: 1, solvent: 'neat', ...(c.cond ?? {}) });
    const prodFormulas = res.newNodes.map((n) => computeSummary(n.graph).formula);
    const prodOk = res.matched && c.expectedFormulas.some((ef) => prodFormulas.includes(ef));
    if (prodOk) passProd++;

    const hasThermo = typeof res.deltaGKjMol === 'number' && Number.isFinite(res.deltaGKjMol);
    if (prodOk && hasThermo) passThermo++;

    const mechPlan = res.matched
      ? buildMechanismPlan({
          title: res.title,
          reactionClass: res.reactionClass,
          reactantNames: nodes.map((n) => n.title),
          productNames: res.newNodes.map((n) => n.title),
        })
      : null;
    const mechStages = mechPlan?.stages?.length ?? 0;
    if (prodOk && mechStages > 0) passMech++;

    let mpBpStr = '-';
    if (prodOk && (c.refMpC !== undefined || c.refBpC !== undefined)) {
      const targetNode = res.newNodes.find((n) => c.expectedFormulas.includes(computeSummary(n.graph).formula));
      if (targetNode) {
        const pc = estimatePhyschemWasmSync(targetNode.graph);
        const parts: string[] = [];
        if (c.refMpC !== undefined && pc?.mpC !== undefined && pc?.mpC !== null) {
          const err = Math.abs(pc.mpC - c.refMpC);
          mpCount++; mpErrSum += err;
          parts.push(`mp=${pc.mpC.toFixed(1)}°C(ref ${c.refMpC})`);
        }
        if (c.refBpC !== undefined && pc?.bpC !== undefined && pc?.bpC !== null) {
          const err = Math.abs(pc.bpC - c.refBpC);
          bpCount++; bpErrSum += err;
          parts.push(`bp=${pc.bpC.toFixed(1)}°C(ref ${c.refBpC})`);
        }
        mpBpStr = parts.join(' | ') || '-';
      }
    }

    rows.push({
      id: c.id,
      chapter: c.chapter,
      name: c.name,
      prodOk,
      matched: res.matched,
      gotFormulas: prodFormulas.join(' + ') || '(无产物)',
      expectedProductName: c.expectedProductName,
      title: res.title,
      deltaG: typeof res.deltaGKjMol === 'number' ? `${res.deltaGKjMol.toFixed(1)}` : 'N/A',
      deltaGDagger: typeof res.deltaGDaggerKjMol === 'number' ? `${res.deltaGDaggerKjMol.toFixed(1)}` : 'N/A',
      mechName: mechPlan?.mechanismName ?? '-',
      mechStages,
      mpBpStr,
    });
  }

  console.log(`CLAYDEN_BENCH SUMMARY: total=${CLAYDEN_CASES.length} | prodPass=${passProd}/${CLAYDEN_CASES.length} (${((passProd / CLAYDEN_CASES.length) * 100).toFixed(1)}%) | thermoPresent=${passThermo}/${passProd} | mechPresent=${passMech}/${passProd} | mpMAE=${mpCount ? (mpErrSum / mpCount).toFixed(1) : 'N/A'}°C(n=${mpCount}) | bpMAE=${bpCount ? (bpErrSum / bpCount).toFixed(1) : 'N/A'}°C(n=${bpCount})`);
  console.log('\n--- PASSED ---');
  for (const r of rows.filter((x) => x.prodOk)) {
    console.log(`PASS #${r.id} [${r.chapter}] ${r.name} => ${r.gotFormulas} | title="${r.title}" | ΔG=${r.deltaG} ΔG‡=${r.deltaGDagger} | mech="${r.mechName}"(${r.mechStages} steps) | ${r.mpBpStr}`);
  }
  console.log('\n--- FAILED ---');
  for (const r of rows.filter((x) => !x.prodOk)) {
    console.log(`FAIL #${r.id} [${r.chapter}] ${r.name} | matched=${r.matched} | got=[${r.gotFormulas}] | expected=[${r.expectedProductName}] | title="${r.title}" | ΔG=${r.deltaG} ΔG‡=${r.deltaGDagger} | mech="${r.mechName}"(${r.mechStages})`);
  }
}

void main();
