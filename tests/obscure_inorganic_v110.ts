/**
 * v1.1.0 冷门/高难无机反应 + 物理描述符溶剂冲突 + Jenkins-Glasser VBT 实测基准套件
 * 直接调用真实 Web WASM GEM（71 元素 / 1,556 物种）、物理描述符溶剂冲突引擎、VBT 与 Stage 2 核算。
 */
import * as OCL from 'openchemlib';
import {
  solveInorganicEquilibrium,
  estimateVbtSaltThermoWasm,
} from '../src/kernel/kernelBridge';
import { inspectSolventReagentConflicts } from '../src/kernel/propertyReactivityEngine';
import { analyzeGraphLocal } from '../src/kernel/localKernel';
import { parseV2000MolfileLocal } from '../src/kernel/dagAndExport';
import type { CanvasNode, ChemGraph } from '../src/kernel/types';

function makeNode(id: string, title: string, smi: string): CanvasNode {
  const m = OCL.Molecule.fromSmiles(smi);
  if (m.getAllAtoms() === 1 && /^\[[A-Z][a-z]?\]$/.test(smi)) {
    m.setAtomAbnormalValence(0, 0);
  }
  m.inventCoordinates();
  const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id);
  const analyzed = analyzeGraphLocal(raw as ChemGraph, true);
  return {
    id,
    title,
    x: 0,
    y: 0,
    notes: '',
    graph: analyzed.graph,
  };
}

interface GemCase {
  name: string;
  reactants: Array<{ formula: string; moles: number; title?: string }>;
  tempK: number;
  solvent?: string;
  expectReacted: boolean;
  expectProducts?: string[];
  expectMissingElement?: string;
}

const GEM_CASES: GemCase[] = [
  {
    name: '19 S + 3 AsF₅ → S₁₉(AsF₆)₂ + AsF₃',
    reactants: [
      { formula: 'S', moles: 19, title: '硫' },
      { formula: 'AsF5', moles: 3, title: '五氟化砷' },
    ],
    tempK: 298.15,
    expectReacted: true,
    expectProducts: ['As2F12S19', 'AsF3'],
  },
  {
    name: '8 S + 3 AsF₅ → S₈(AsF₆)₂ + AsF₃',
    reactants: [
      { formula: 'S', moles: 8, title: '硫' },
      { formula: 'AsF5', moles: 3, title: '五氟化砷' },
    ],
    tempK: 298.15,
    expectReacted: true,
    expectProducts: ['As2F12S8', 'AsF3'],
  },
  {
    name: '4 S + 3 AsF₅ → S₄(AsF₆)₂ + AsF₃',
    reactants: [
      { formula: 'S', moles: 4, title: '硫' },
      { formula: 'AsF5', moles: 3, title: '五氟化砷' },
    ],
    tempK: 298.15,
    expectReacted: true,
    expectProducts: ['As2F12S4', 'AsF3'],
  },
  {
    name: '4 Se + 3 AsF₅ → Se₄(AsF₆)₂ + AsF₃',
    reactants: [
      { formula: 'Se', moles: 4, title: '硒' },
      { formula: 'AsF5', moles: 3, title: '五氟化砷' },
    ],
    tempK: 298.15,
    expectReacted: true,
    expectProducts: ['As2F12Se4', 'AsF3'],
  },
  {
    name: '4 Te + 3 AsF₅ → Te₄(AsF₆)₂ + AsF₃',
    reactants: [
      { formula: 'Te', moles: 4, title: '碲' },
      { formula: 'AsF5', moles: 3, title: '五氟化砷' },
    ],
    tempK: 298.15,
    expectReacted: true,
    expectProducts: ['As2F12Te4', 'AsF3'],
  },
  {
    name: '2 Au + 3 Cl₂ → 2 AuCl₃（贵金属金氯化）',
    reactants: [
      { formula: 'Au', moles: 2 },
      { formula: 'Cl2', moles: 3 },
    ],
    tempK: 350,
    expectReacted: true,
    expectProducts: ['AuCl3'],
  },
  {
    name: 'Pt + 2 F₂ → PtF₄（铂氟化）',
    reactants: [
      { formula: 'Pt', moles: 1 },
      { formula: 'F2', moles: 2 },
    ],
    tempK: 400,
    expectReacted: true,
    expectProducts: ['F4Pt'],
  },
  {
    name: 'Pd + Cl₂ → PdCl₂（钯氯化）',
    reactants: [
      { formula: 'Pd', moles: 1 },
      { formula: 'Cl2', moles: 1 },
    ],
    tempK: 350,
    expectReacted: true,
    expectProducts: ['Cl2Pd'],
  },
  {
    name: 'Os + 2 O₂ → OsO₄（锇氧化）',
    reactants: [
      { formula: 'Os', moles: 1 },
      { formula: 'O2', moles: 2 },
    ],
    tempK: 400,
    expectReacted: true,
    expectProducts: ['O4Os'],
  },
  {
    name: 'Ir + 3 F₂ → IrF₆（铱六氟化）',
    reactants: [
      { formula: 'Ir', moles: 1 },
      { formula: 'F2', moles: 3 },
    ],
    tempK: 450,
    expectReacted: true,
    expectProducts: ['F6Ir'],
  },
  {
    name: 'Sb₂S₃ + 3 Fe → 2 Sb + 3 FeS（辉锑矿铁置换炼锑）',
    reactants: [
      { formula: 'Sb2S3', moles: 1 },
      { formula: 'Fe', moles: 3 },
    ],
    tempK: 900,
    expectReacted: true,
    expectProducts: ['Sb', 'FeS'],
  },
  {
    name: 'Bi₂O₃ + 3 C → 2 Bi + 3 CO（碳热还原炼铋）',
    reactants: [
      { formula: 'Bi2O3', moles: 1 },
      { formula: 'C', moles: 3 },
    ],
    tempK: 1000,
    expectReacted: true,
    expectProducts: ['Bi'],
  },
  {
    name: 'Xe + 2 F₂ → XeF₄（稀有气体氟化）',
    reactants: [
      { formula: 'Xe', moles: 1 },
      { formula: 'F2', moles: 2 },
    ],
    tempK: 500,
    expectReacted: true,
    expectProducts: ['F4Xe'],
  },
  {
    name: '2 HF + SbF₅ → H₂FSbF₆（魔酸超强酸）',
    reactants: [
      { formula: 'HF', moles: 2 },
      { formula: 'SbF5', moles: 1 },
    ],
    tempK: 298.15,
    expectReacted: true,
    expectProducts: ['F7H2Sb'],
  },
  {
    name: '缺元素优雅早退：PuO₂（不报残差熔断）',
    reactants: [{ formula: 'PuO2', moles: 1 }],
    tempK: 298.15,
    expectReacted: false,
    expectMissingElement: 'Pu',
  },
];

async function main() {
  let pass = 0;
  let fail = 0;

  console.log('=== 1. 全周期表 71 元素 WASM GEM 冷门反应实测 ===');
  for (const tc of GEM_CASES) {
    const res = await solveInorganicEquilibrium({
      reactants: tc.reactants.map((r) => ({
        formula: r.formula,
        smiles: '',
        moles: r.moles,
        title: r.title ?? r.formula,
      })),
      tempK: tc.tempK,
      solvent: tc.solvent ?? 'neat',
    });
    const prodFormulas = res.products.map((p) => p.formula);
    let ok = res.reacted === tc.expectReacted;
    if (ok && tc.expectProducts) {
      ok = tc.expectProducts.every((ef) => prodFormulas.includes(ef));
    }
    if (ok && tc.expectMissingElement) {
      ok = res.summaryZh.includes(tc.expectMissingElement) && !res.summaryZh.includes('残差超限');
    }
    if (ok) {
      pass++;
      console.log(`PASS  ${tc.name}  |  ΔrG=${res.deltaGKj} kJ/mol  |  eq: ${res.equationText || res.summaryZh}`);
    } else {
      fail++;
      console.log(`FAIL  ${tc.name}  |  got reacted=${res.reacted}, prods=${JSON.stringify(prodFormulas)}, msg=${res.summaryZh}`);
    }
  }

  console.log('\n=== 2. 无硬编码物理描述符溶剂冲突实测（Gutmann DN × 路易斯酸性）===');
  const nS = makeNode('s1', '硫', '[S]');
  const conflictTests: Array<{ name: string; smi: string; solvent: 'dmso' | 'dmf' | 'dcm'; expectConflict: boolean }> = [
    { name: 'AsF₅ + S in DMSO（应红框冲突）', smi: 'F[As](F)(F)(F)F', solvent: 'dmso', expectConflict: true },
    { name: 'SbF₅ + S in DMSO（应红框冲突）', smi: 'F[Sb](F)(F)(F)F', solvent: 'dmso', expectConflict: true },
    { name: 'BF₃ + S in DMF（应红框冲突）', smi: 'FB(F)F', solvent: 'dmf', expectConflict: true },
    { name: 'GeCl₄ + S in DMSO（应红框冲突）', smi: 'Cl[Ge](Cl)(Cl)Cl', solvent: 'dmso', expectConflict: true },
    { name: 'SF₆ + S in DMSO（八面体屏蔽，不应误报）', smi: 'FS(F)(F)(F)(F)F', solvent: 'dmso', expectConflict: false },
    { name: 'AsF₅ + S in DCM（低给体数非亲核溶剂，不冲突）', smi: 'F[As](F)(F)(F)F', solvent: 'dcm', expectConflict: false },
  ];
  for (const ct of conflictTests) {
    const nReag = makeNode('r1', ct.name.split(' ')[0], ct.smi);
    const rep = inspectSolventReagentConflicts([nReag, nS], ct.solvent, 298.15);
    const hit = Boolean(rep);
    if (hit === ct.expectConflict) {
      pass++;
      console.log(`PASS  ${ct.name}  |  conflict=${hit}${rep ? ` (${rep.title})` : ''}`);
    } else {
      fail++;
      console.log(`FAIL  ${ct.name}  |  expected=${ct.expectConflict}, got=${hit}`);
    }
  }

  console.log('\n=== 3. Jenkins–Glasser VBT 库外新型离子盐实时估算 + GEM 注入实测 ===');
  const vbtS19 = await estimateVbtSaltThermoWasm({
    saltFormula: 'S19(AsF6)2',
    ions: [
      { formula: 'S19', charge: 2, count: 1, gasHfKj: 1520.0 },
      { formula: 'AsF6', charge: -1, count: 2, volumeNm3: 0.110, gasHfKj: -1750.0 },
    ],
    tempK: 298.15,
  });
  const vbtS20 = await estimateVbtSaltThermoWasm({
    saltFormula: 'S20B12Cl12',
    ions: [
      { formula: 'S20', charge: 2, count: 1 },
      { formula: 'B12Cl12', charge: -2, count: 1 },
    ],
    tempK: 298.15,
  });
  if (
    vbtS19.formulaAscii === 'As2F12S19' &&
    vbtS19.uPotKj > 1000 &&
    vbtS20.formulaAscii === 'B12Cl12S20' &&
    vbtS20.formulaUnitVolumeNm3 > vbtS19.formulaUnitVolumeNm3
  ) {
    pass++;
    console.log(
      `PASS  VBT S19(AsF6)2: Vm=${vbtS19.formulaUnitVolumeNm3} nm³, U_POT=${vbtS19.uPotKj} kJ/mol, S°=${vbtS19.s298J} J/mol·K, ΔfH°=${vbtS19.hf298Kj} kJ/mol`
    );
    console.log(
      `PASS  VBT [S20][B12Cl12]: Vm=${vbtS20.formulaUnitVolumeNm3} nm³, U_POT=${vbtS20.uPotKj} kJ/mol, S°=${vbtS20.s298J} J/mol·K`
    );
  } else {
    fail++;
    console.log('FAIL  VBT estimate:', vbtS19, vbtS20);
  }

  console.log(`\nOBSCURE_SUITE TOTAL=${pass + fail} | PASS=${pass} | FAIL=${fail}`);
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
