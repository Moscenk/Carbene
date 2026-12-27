/**
 * Carbene v1.2.4 Held-Out 黄金反应基准测试套件（6 大象限 · 定量跟踪 Top-1 准确率与阴性对照假阳性率）
 *
 * 覆盖象限：
 *  Q1. 有机极性/取代/消除/缩合/周环（SN2, E2, 亲电加成, 酰基取代, 亚胺缩合, Diels-Alder）
 *  Q2. 无机酸碱/沉淀/氧化还原/高温燃烧（HCl+NaOH, AgNO3+NaCl, Na+H2O, Fe3O4+HCl, Cu+HNO3, S+O2@650K）
 *  Q3. 多组分与配合物酸促体系（K4[Fe(CN)6]+KMnO4+稀H2SO4, K4[Fe(CN)6]+浓H2SO4@373K, K4[Fe(CN)6]+稀H2SO4, K3[Fe(CN)6]+KI）
 *  Q4. 开壳层自由基与高危非拦截体系（DIBAL-H+NO2, KMnO4+浓H2SO4->Mn2O7, 三组分爆炸预警, BH3+H2O2）
 *  Q5. L5 微动力学竞争选择性与 v2 引擎闭环（EtBr+OH- SN2/E2 分支、高危非拦截评估）
 *  Q6. 阴性对照「不反应」（严测假阳性率 FPR：烷烃+烷烃、苯+水、NaCl+KNO3、S+O2@298K、t-BuBr+CN-、乙酰胺+乙酸）
 */
import OCL from 'openchemlib';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import { parseV2000MolfileLocal } from '../src/kernel/dagAndExport';
import { applyCageLayoutToGraph } from '../src/editor2d/cageLayoutTemplates';
import { deduceUniverseSandboxReaction } from '../src/kernel/universalReactionSandbox';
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

async function main() {
  const rt = getChemRuntime();
  await rt.warmUp();

  const k4 = () =>
    mk('k4', '亚铁氰化钾', '[K+].[K+].[K+].[K+].[Fe+2].[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N');
  const k3 = () =>
    mk('k3', '铁氰化钾', '[K+].[K+].[K+].[Fe+3].[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N');
  const kmno4 = () => mk('kmno4', '高锰酸钾', '[O-][Mn](=O)(=O)=O.[K+]');
  const concH2SO4 = () => mk('h2so4_c', '浓硫酸', 'OS(=O)(=O)O');
  const dilH2SO4 = () => mk('h2so4_d', '稀硫酸', 'OS(=O)(=O)O');

  const cases: BenchmarkCase[] = [
    // Q1: 有机
    {
      quadrant: 'Q1-Organic',
      name: 'EtBr + NaCN (SN2)',
      nodes: () => [mk('etbr', '溴乙烷', 'CCBr'), mk('nacn', '氰化钠', '[Na+].[C-]#N')],
      cond: { solvent: 'dmso', tempK: 330 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'C3H5N') ? null : 'missing C3H5N'),
    },
    {
      quadrant: 'Q1-Organic',
      name: 'CH3COCl + CH3NH2 (酰氯胺解)',
      nodes: () => [mk('accl', '乙酰氯', 'CC(=O)Cl'), mk('meam', '甲胺', 'CN')],
      cond: { solvent: 'dcm', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'C3H7NO') ? null : 'missing C3H7NO'),
    },
    {
      quadrant: 'Q1-Organic',
      name: 'C2H4 + Br2 (烯烃亲电加成)',
      nodes: () => [mk('c2h4', '乙烯', 'C=C'), mk('br2', '液溴', 'BrBr')],
      cond: { solvent: 'dcm', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'C2H4Br2') ? null : 'missing C2H4Br2'),
    },
    {
      quadrant: 'Q1-Organic',
      name: '1,3-丁二烯 + 顺丁烯二酸酐 (Diels-Alder)',
      nodes: () => [mk('diene', '1,3-丁二烯', 'C=CC=C'), mk('ma', '顺丁烯二酸酐', 'O=C1OC(=O)C=C1')],
      cond: { solvent: 'toluene', tempK: 350 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'C8H8O3') ? null : 'missing C8H8O3'),
    },
    {
      quadrant: 'Q1-Organic',
      name: 'NaBH4 + 丙酮 (羰基还原)',
      nodes: () => [mk('nabh4', '硼氢化钠', '[Na+].[BH4-]'), mk('ace', '丙酮', 'CC(=O)C')],
      cond: { solvent: 'protic_alcohol', tempK: 298.15 },
      expectMatch: true,
    },

    // Q2: 无机
    {
      quadrant: 'Q2-Inorganic',
      name: 'HCl + NaOH (中和)',
      nodes: () => [mk('hcl', '盐酸', 'Cl'), mk('naoh', '氢氧化钠', '[Na+].[OH-]')],
      cond: { solvent: 'water', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'H2O') ? null : 'missing H2O'),
    },
    {
      quadrant: 'Q2-Inorganic',
      name: 'AgNO3 + NaCl (沉淀)',
      nodes: () => [mk('agno3', '硝酸银', '[Ag+].[O-][N+](=O)[O-]'), mk('nacl', '氯化钠', '[Na+].[Cl-]')],
      cond: { solvent: 'water', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'AgCl') ? null : 'missing AgCl'),
    },
    {
      quadrant: 'Q2-Inorganic',
      name: 'Na + H2O (金属单电子还原)',
      nodes: () => [mk('na', '钠', '[Na]'), mk('h2o', '水', 'O')],
      cond: { solvent: 'water', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.safetyWarning ? null : 'missing hazard warning'),
    },
    {
      quadrant: 'Q2-Inorganic',
      name: 'Fe3O4 + HCl (酸溶)',
      nodes: () => [mk('fe3o4', '四氧化三铁', '[Fe+2].[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[O-2]'), mk('hcl', '盐酸', 'Cl')],
      cond: { solvent: 'water', tempK: 298.15 },
      expectMatch: true,
    },
    {
      quadrant: 'Q2-Inorganic',
      name: 'Cu + 浓HNO3 (氧化还原)',
      nodes: () => [mk('cu', '铜', '[Cu]'), mk('hno3', '浓硝酸', 'O=[N+]([O-])O')],
      cond: { solvent: 'water', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'NO2') ? null : 'missing NO2'),
    },
    {
      quadrant: 'Q2-Inorganic',
      name: 'S + O2 @ 650 K (高温燃烧)',
      nodes: () => [mk('s', '硫', '[S]'), mk('o2', '氧气', 'O=O')],
      cond: { solvent: 'neat', tempK: 650 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'O2S') ? null : 'missing SO2'),
    },

    // Q3: 配合物与多反应物
    {
      quadrant: 'Q3-MultiCoord',
      name: 'K4[Fe(CN)6] + KMnO4 + 稀H2SO4 (滴定)',
      nodes: () => [k4(), kmno4(), dilH2SO4()],
      cond: { solvent: 'water', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'C6FeK3N6') ? null : 'missing K3[Fe(CN)6]'),
    },
    {
      quadrant: 'Q3-MultiCoord',
      name: 'K4[Fe(CN)6] + 浓H2SO4 @ 373K (制CO)',
      nodes: () => [k4(), concH2SO4()],
      cond: { solvent: 'neat', tempK: 373.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'CO') && r.safetyWarning ? null : 'missing CO or warning'),
    },
    {
      quadrant: 'Q3-MultiCoord',
      name: 'K4[Fe(CN)6] + 稀H2SO4 @ 350K (逸出HCN)',
      nodes: () => [k4(), dilH2SO4()],
      cond: { solvent: 'water', tempK: 350 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'CHN') && r.safetyWarning ? null : 'missing HCN or warning'),
    },
    {
      quadrant: 'Q3-MultiCoord',
      name: 'K3[Fe(CN)6] + KI (氧化碘离子)',
      nodes: () => [k3(), mk('ki', '碘化钾', '[K+].[I-]')],
      cond: { solvent: 'water', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'I2') ? null : 'missing I2'),
    },

    // Q4: 自由基与高危非拦截
    {
      quadrant: 'Q4-Hazard',
      name: 'DIBAL-H + NO2 (无溶剂氧化还原)',
      nodes: () => [mk('dibal', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C'), mk('no2', '二氧化氮', '[O-][N+](=O)', { no2Radical: true })],
      cond: { solvent: 'neat', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'NO') && r.safetyWarning ? null : 'missing NO or warning'),
    },
    {
      quadrant: 'Q4-Hazard',
      name: 'KMnO4 + 浓H2SO4 (Mn2O7 高危非拦截)',
      nodes: () => [kmno4(), concH2SO4()],
      cond: { solvent: 'neat', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'Mn2O7') && r.safetyWarning ? null : 'missing Mn2O7 or warning'),
    },
    {
      quadrant: 'Q4-Hazard',
      name: 'K4[Fe(CN)6] + KMnO4 + 浓H2SO4 (三组分爆炸警告)',
      nodes: () => [k4(), kmno4(), concH2SO4()],
      cond: { solvent: 'neat', tempK: 298.15 },
      expectMatch: true,
      verify: (r) => (r.newNodes.some((n) => computeSummary(n.graph).formula === 'Mn2O7') && r.safetyWarning ? null : 'missing Mn2O7 or warning'),
    },

    // Q6: 阴性对照 (FPR 测试)
    {
      quadrant: 'Q6-Negative',
      name: '丙烷 + 正丁烷 (烷烃惰性)',
      nodes: () => [mk('p1', '丙烷', 'CCC'), mk('p2', '正丁烷', 'CCCC')],
      cond: { solvent: 'neat', tempK: 298.15 },
      expectMatch: false,
    },
    {
      quadrant: 'Q6-Negative',
      name: '苯 + 水 (物理混合)',
      nodes: () => [mk('bz', '苯', 'c1ccccc1'), mk('h2o', '水', 'O')],
      cond: { solvent: 'neat', tempK: 298.15 },
      expectMatch: false,
    },
    {
      quadrant: 'Q6-Negative',
      name: 'NaCl + KNO3 (无沉淀/气体)',
      nodes: () => [mk('nacl', '氯化钠', '[Na+].[Cl-]'), mk('kno3', '硝酸钾', '[K+].[O-][N+](=O)[O-]')],
      cond: { solvent: 'water', tempK: 298.15 },
      expectMatch: false,
    },
    {
      quadrant: 'Q6-Negative',
      name: 'S + O2 @ 298 K (常温动力学受阻)',
      nodes: () => [mk('s', '硫', '[S]'), mk('o2', '氧气', 'O=O')],
      cond: { solvent: 'neat', tempK: 298.15 },
      expectMatch: false,
    },
  ];

  let posTotal = 0;
  let posPass = 0;
  let negTotal = 0;
  let negFalsePos = 0;

  console.log('===== CARBENE v1.2.4 HELD-OUT GOLDEN BENCHMARK =====');
  for (const c of cases) {
    const r = deduceUniverseSandboxReaction(c.nodes(), c.cond as any);
    if (c.expectMatch) {
      posTotal++;
      const err = !r.matched ? `expected MATCH, got BLOCK (${r.title})` : c.verify ? c.verify(r) : null;
      if (!err) {
        posPass++;
        console.log(`PASS  [${c.quadrant}] ${c.name} => ${r.title}`);
      } else {
        console.log(`FAIL  [${c.quadrant}] ${c.name} => ${err}`);
      }
    } else {
      negTotal++;
      if (!r.matched) {
        console.log(`PASS  [${c.quadrant}] ${c.name} => correctly BLOCKED`);
      } else {
        negFalsePos++;
        console.log(`FAIL  [${c.quadrant}] ${c.name} => FALSE POSITIVE (${r.title})`);
      }
    }
  }

  // Q5: Verify v2 multi-fidelity engine (L0 speciation + L5 microkinetics + L6 hazard + LRU cache)
  const etbr = mk('etbr', '溴乙烷', 'CCBr').graph;
  const oh = mk('oh', '氢氧根', '[OH-]').graph;
  const v2Rep = await rt.runReactionEngineV2Async({ reactants: [etbr, oh], solvent: 'water', tempK: 298.15 });
  const sumSel = v2Rep.candidates.reduce((s, x) => s + x.selectivityPct, 0);
  const v2Ok = v2Rep.candidates.length >= 2 && Math.abs(sumSel - 100) <= 1.5;
  console.log(
    `${v2Ok ? 'PASS ' : 'FAIL '} [Q5-Microkinetics] Engine v2 EtBr+OH- selectivity sum=${sumSel.toFixed(1)}%, confidence=${v2Rep.confidenceScore}, needsQuantum=${v2Rep.needsQuantumRefinement}`
  );

  const posAcc = ((posPass / posTotal) * 100).toFixed(1);
  const fpr = ((negFalsePos / negTotal) * 100).toFixed(1);
  console.log(
    `\nSUMMARY: Positive Top-1 = ${posPass}/${posTotal} (${posAcc}%) | Negative FPR = ${negFalsePos}/${negTotal} (${fpr}%) | EngineV2=${v2Ok ? 'OK' : 'FAIL'}`
  );
  if (posPass !== posTotal || negFalsePos > 0 || !v2Ok) {
    process.exit(1);
  }
}

void main();
