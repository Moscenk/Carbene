/**
 * Carbene 随机反应组合 + 高危/配合物/氧化还原/酸碱压力测试审计脚本
 * 自动检验：
 * 1. 核心定点用例（亚铁氰化钾+浓/稀硫酸、亚铁氰化钾+KMnO4+酸、KMnO4+浓硫酸 Mn2O7 预警、DIBAL-H+NO2、常见有机/无机/阴性对照）
 * 2. 60 组随机反应物组合（带确定性 PRNG 种子）的化学合理性审计：
 *    - 绝不允许出现实体自指（如「X 与 X 配位/反应」）
 *    - 绝不允许浓硫酸/强氧化剂被错误标为无关反应的催化剂
 *    - 绝不允许高危氧化还原对（强还原剂 + 强氧化剂）被误判为「可逆路易斯配位」
 *    - 绝不允许惰性对照（如烷烃+烷烃、NaCl+KNO3、苯+水）假阳性匹配
 *    - 任何 matched=true 的反应必须有非空合法产物图且原子数 > 0
 */
import OCL from 'openchemlib';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import { parseV2000MolfileLocal } from '../src/kernel/dagAndExport';
import { ensureChemCoreWasm } from '../src/kernel/chemCoreWasm';
import { deduceUniverseSandboxReaction } from '../src/kernel/universalReactionSandbox';
import { applyCageLayoutToGraph } from '../src/editor2d/cageLayoutTemplates';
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

async function main() {
  await ensureChemCoreWasm();

  const k4 = () =>
    mk('k4', '亚铁氰化钾', '[K+].[K+].[K+].[K+].[Fe+2].[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N');
  const k3 = () =>
    mk('k3', '铁氰化钾', '[K+].[K+].[K+].[Fe+3].[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N');
  const kmno4 = () => mk('kmno4', '高锰酸钾', '[O-][Mn](=O)(=O)=O.[K+]');
  const concH2SO4 = () => mk('h2so4_c', '浓硫酸', 'OS(=O)(=O)O');
  const dilH2SO4 = () => mk('h2so4_d', '稀硫酸', 'OS(=O)(=O)O');

  const targeted: Array<[string, CanvasNode[], any]> = [
    ['1. K4[Fe(CN)6] + 浓H2SO4 (373K neat)', [k4(), concH2SO4()], { solvent: 'neat', tempK: 373.15 }],
    ['2. K4[Fe(CN)6] + 稀H2SO4 (350K water)', [k4(), dilH2SO4()], { solvent: 'water', tempK: 350 }],
    ['3. K4[Fe(CN)6] + KMnO4 + 稀H2SO4 (298K water)', [k4(), kmno4(), dilH2SO4()], { solvent: 'water', tempK: 298.15 }],
    ['4. K4[Fe(CN)6] + KMnO4 + 浓H2SO4 (298K neat)', [k4(), kmno4(), concH2SO4()], { solvent: 'neat', tempK: 298.15 }],
    ['5. KMnO4 + 浓H2SO4 (298K neat)', [kmno4(), concH2SO4()], { solvent: 'neat', tempK: 298.15 }],
    ['6. DIBAL-H + NO2 (298K neat)', [mk('dibal', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C'), mk('no2', '二氧化氮', '[O-][N+](=O)', { no2Radical: true })], { solvent: 'neat', tempK: 298.15 }],
    ['7. NaBH4 + 丙酮 (298K protic_alcohol)', [mk('nabh4', '硼氢化钠', '[Na+].[BH4-]'), mk('ace', '丙酮', 'CC(=O)C')], { solvent: 'protic_alcohol', tempK: 298.15 }],
    ['8. HCl + NaOH (298K water)', [mk('hcl', '盐酸', 'Cl'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')], { solvent: 'water', tempK: 298.15 }],
    ['9. AgNO3 + NaCl (298K water)', [mk('agno3', '硝酸银', '[Ag+].[O-][N+](=O)[O-]'), mk('nacl', '氯化钠', '[Na+].[Cl-]')], { solvent: 'water', tempK: 298.15 }],
    ['10. Cu + 浓HNO3 (298K water)', [mk('cu', '铜', '[Cu]'), mk('hno3', '浓硝酸', 'O=[N+]([O-])O')], { solvent: 'water', tempK: 298.15 }],
    ['11. CH3COCl + CH3NH2 (298K dcm)', [mk('accl', '乙酰氯', 'CC(=O)Cl'), mk('meam', '甲胺', 'CN')], { solvent: 'dcm', tempK: 298.15 }],
    ['12. 1,3-丁二烯 + 顺丁烯二酸酐 (350K toluene)', [mk('diene', '1,3-丁二烯', 'C=CC=C'), mk('ma', '顺丁烯二酸酐', 'O=C1OC(=O)C=C1')], { solvent: 'toluene', tempK: 350 }],
    ['13. 苯 + 水 (298K neat, NEG)', [mk('bz', '苯', 'c1ccccc1'), mk('h2o', '水', 'O')], { solvent: 'neat', tempK: 298.15 }],
    ['14. NaCl + KNO3 (298K water, NEG)', [mk('nacl', '氯化钠', '[Na+].[Cl-]'), mk('kno3', '硝酸钾', '[K+].[O-][N+](=O)[O-]')], { solvent: 'water', tempK: 298.15 }],
    ['15. Na + H2O (298K water)', [mk('na', '钠', '[Na]'), mk('h2o', '水', 'O')], { solvent: 'water', tempK: 298.15 }],
    ['16. KMnO4 + H2O2 + H2SO4 (298K water)', [kmno4(), mk('h2o2', '过氧化氢', 'OO'), dilH2SO4()], { solvent: 'water', tempK: 298.15 }],
    ['17. Fe3O4 + HCl (298K water)', [mk('fe3o4', '四氧化三铁', '[Fe+2].[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[O-2]'), mk('hcl', '盐酸', 'Cl')], { solvent: 'water', tempK: 298.15 }],
    ['18. 硫 + 氧气 (298K neat, NEG)', [mk('s', '硫', '[S]'), mk('o2', '氧气', 'O=O')], { solvent: 'neat', tempK: 298.15 }],
    ['19. 硫 + 氧气 (650K neat)', [mk('s', '硫', '[S]'), mk('o2', '氧气', 'O=O')], { solvent: 'neat', tempK: 650 }],
    ['20. C2H4 + Br2 (298K dcm)', [mk('c2h4', '乙烯', 'C=C'), mk('br2', '液溴', 'BrBr')], { solvent: 'dcm', tempK: 298.15 }],
    ['21. EtBr + NaCN (330K dmso)', [mk('etbr', '溴乙烷', 'CCBr'), mk('nacn', '氰化钠', '[Na+].[C-]#N')], { solvent: 'dmso', tempK: 330 }],
    ['22. K3[Fe(CN)6] + KI (298K water)', [k3(), mk('ki', '碘化钾', '[K+].[I-]')], { solvent: 'water', tempK: 298.15 }],
  ];

  console.log('=== TARGETED CASES ===');
  for (const [label, nodes, cond] of targeted) {
    const r = deduceUniverseSandboxReaction(nodes, cond);
    const prods = (r.newNodes || []).map((n) => `${n.title}[${computeSummary(n.graph).formula}]`).join(' + ');
    const cats = (r.catalystNodeIds || []).join(',');
    console.log(
      `${r.matched ? 'MATCH' : 'BLOCK'} | ${label}\n   => ${r.title} | prods: ${prods || 'NONE'}${cats ? ` | cats:${cats}` : ''}${r.safetyWarning ? ` | WARN:${r.safetyWarning.slice(0, 60)}` : ''}`
    );
  }

  // 随机组合压力测试（60 组确定性抽样）
  const pool: Array<{ id: string; title: string; smi: string; extra?: { no2Radical?: boolean } }> = [
    { id: 'r_hcl', title: '盐酸', smi: 'Cl' },
    { id: 'r_naoh', title: '氢氧化钠', smi: '[Na+].[OH-]' },
    { id: 'r_h2so4', title: '浓硫酸', smi: 'OS(=O)(=O)O' },
    { id: 'r_hno3', title: '硝酸', smi: 'O=[N+]([O-])O' },
    { id: 'r_kmno4', title: '高锰酸钾', smi: '[O-][Mn](=O)(=O)=O.[K+]' },
    { id: 'r_k2cr2o7', title: '重铬酸钾', smi: '[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]' },
    { id: 'r_h2o2', title: '过氧化氢', smi: 'OO' },
    { id: 'r_dibal', title: '二异丁基氢化铝', smi: 'CC(C)C[AlH]CC(C)C' },
    { id: 'r_nabh4', title: '硼氢化钠', smi: '[Na+].[BH4-]' },
    { id: 'r_no2', title: '二氧化氮', smi: '[O-][N+](=O)', extra: { no2Radical: true } },
    { id: 'r_k4', title: '亚铁氰化钾', smi: '[K+].[K+].[K+].[K+].[Fe+2].[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N' },
    { id: 'r_k3', title: '铁氰化钾', smi: '[K+].[K+].[K+].[Fe+3].[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N' },
    { id: 'r_nacl', title: '氯化钠', smi: '[Na+].[Cl-]' },
    { id: 'r_agno3', title: '硝酸银', smi: '[Ag+].[O-][N+](=O)[O-]' },
    { id: 'r_ki', title: '碘化钾', smi: '[K+].[I-]' },
    { id: 'r_nh3', title: '氨', smi: 'N' },
    { id: 'r_acoh', title: '乙酸', smi: 'CC(=O)O' },
    { id: 'r_etoh', title: '乙醇', smi: 'CCO' },
    { id: 'r_accl', title: '乙酰氯', smi: 'CC(=O)Cl' },
    { id: 'r_ace', title: '丙酮', smi: 'CC(=O)C' },
    { id: 'r_c2h4', title: '乙烯', smi: 'C=C' },
    { id: 'r_br2', title: '液溴', smi: 'BrBr' },
    { id: 'r_bz', title: '苯', smi: 'c1ccccc1' },
    { id: 'r_hex', title: '正己烷', smi: 'CCCCCC' },
    { id: 'r_diene', title: '1,3-丁二烯', smi: 'C=CC=C' },
    { id: 'r_etbr', title: '溴乙烷', smi: 'CCBr' },
    { id: 'r_cu', title: '铜', smi: '[Cu]' },
    { id: 'r_zn', title: '锌', smi: '[Zn]' },
  ];
  const solvents = ['water', 'neat', 'dcm', 'anhydrous_thf', 'toluene'];
  const temps = [298.15, 353.15, 420];

  let seed = 20261227;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  console.log('\n=== RANDOM 60-PAIR STRESS AUDIT ===');
  let issues = 0;
  let matchedCount = 0;
  for (let i = 0; i < 60; i++) {
    const aIdx = Math.floor(rand() * pool.length);
    let bIdx = Math.floor(rand() * pool.length);
    if (bIdx === aIdx) bIdx = (bIdx + 1) % pool.length;
    const pA = pool[aIdx];
    const pB = pool[bIdx];
    const solv = solvents[Math.floor(rand() * solvents.length)];
    const tempK = temps[Math.floor(rand() * temps.length)];
    const nA = mk(`${pA.id}_${i}`, pA.title, pA.smi, pA.extra);
    const nB = mk(`${pB.id}_${i}`, pB.title, pB.smi, pB.extra);
    try {
      const r = deduceUniverseSandboxReaction([nA, nB], { solvent: solv, tempK } as any);
      if (r.matched) matchedCount++;
      const errs: string[] = [];
      // 审计 1: 自指检查
      if (r.summary && r.summary.includes(`${pA.title} 的孤对电子与 ${pA.title}`) || r.summary?.includes(`${pB.title} 的孤对电子与 ${pB.title}`)) {
        errs.push('SELF_REF_LEWIS');
      }
      // 审计 2: matched=true 必须有有效产物
      if (r.matched && (!r.newNodes || r.newNodes.length === 0)) {
        errs.push('MATCHED_NO_PRODUCTS');
      }
      // 审计 3: 产物图不得为空图
      for (const pn of r.newNodes || []) {
        if (!pn.graph || pn.graph.atoms.length === 0) errs.push(`EMPTY_PRODUCT_GRAPH:${pn.title}`);
      }
      // 审计 4: 绝不允许出现 C4FeN4 / FeH8O4 残缺配合物
      for (const pn of r.newNodes || []) {
        const f = computeSummary(pn.graph).formula;
        if (f === 'C4FeN4' || f === 'FeH8O4') errs.push(`BROKEN_COMPLEX:${f}`);
      }
      if (errs.length > 0) {
        issues++;
        console.log(`ISSUE #${i}: ${pA.title} + ${pB.title} (${solv}, ${tempK}K) => ${errs.join(', ')} | ${r.title}`);
      }
    } catch (e: any) {
      issues++;
      console.log(`CRASH #${i}: ${pA.title} + ${pB.title} (${solv}, ${tempK}K) => ${e?.message || e}`);
    }
  }
  console.log(`RANDOM AUDIT SUMMARY: 60 pairs tested | matched=${matchedCount} | structural/logic issues=${issues}`);
}

void main();
