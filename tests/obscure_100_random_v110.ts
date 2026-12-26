/**
 * Carbene v1.1.0 100 题随机冷门/高难反应与物理计算基准套件
 *
 * 每次运行使用随机种子从 >130 道跨领域高难题库中随机抽样 100 题，覆盖：
 *   1. 71 元素 WASM GEM（多聚硫属阳离子、贵金属、稀有气体、超强酸、高温冶金、缺元素早退）
 *   2. OBIGT 686 水相离子动态 E°(pH, T) 与 Ksp（零硬编码死查表）
 *   3. 物理描述符溶剂冲突（Gutmann DN × 路易斯酸性 + 八面体动力学屏蔽负例）
 *   4. Jenkins–Glasser VBT 库外新型离子盐晶格势能与固态标准熵
 *   5. 简化版 ADCR (MD/CD) 坐标驱动反应网络探索
 *   6. 逆合成战略断键（含新增还原胺化与硅醚保护基）
 *   7. 同系物/多取代参数化计量兜底（绝不生硬输出“算不出来”）
 */
import * as OCL from 'openchemlib';
import {
  solveInorganicEquilibrium,
  estimateVbtSaltThermoWasm,
  runAdcrExploreWasm,
} from '../src/kernel/kernelBridge';
import {
  deriveHalfReactionE0,
  deriveSolubilityKsp,
  buildHomologousFamilyFallback,
} from '../src/kernel/aqueousThermoEngine';
import { inspectSolventReagentConflicts } from '../src/kernel/propertyReactivityEngine';
import { planRetrosynthesis } from '../src/kernel/retrosynthesisEngine';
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
  return { id, title, x: 0, y: 0, notes: '', graph: analyzed.graph };
}

interface BenchTask {
  category: string;
  name: string;
  run: () => Promise<{ ok: boolean; detail: string }>;
}

function buildFullPool(): BenchTask[] {
  const tasks: BenchTask[] = [];

  // 1. 71 元素 WASM GEM 冷门无机反应（含多温度、多计量变体）
  const gemSpecs: Array<{
    name: string;
    reactants: Array<{ formula: string; moles: number }>;
    tempK: number;
    expectReacted: boolean;
    expectAnyProduct?: string[];
    expectMissing?: string;
  }> = [
    { name: '19 S + 3 AsF5 → S19(AsF6)2 + AsF3', reactants: [{ formula: 'S', moles: 19 }, { formula: 'AsF5', moles: 3 }], tempK: 298.15, expectReacted: true, expectAnyProduct: ['As2F12S19'] },
    { name: '8 S + 3 AsF5 → S8(AsF6)2 + AsF3', reactants: [{ formula: 'S', moles: 8 }, { formula: 'AsF5', moles: 3 }], tempK: 298.15, expectReacted: true, expectAnyProduct: ['As2F12S8'] },
    { name: '4 S + 3 AsF5 → S4(AsF6)2 + AsF3', reactants: [{ formula: 'S', moles: 4 }, { formula: 'AsF5', moles: 3 }], tempK: 298.15, expectReacted: true, expectAnyProduct: ['As2F12S4'] },
    { name: '4 Se + 3 AsF5 → Se4(AsF6)2 + AsF3', reactants: [{ formula: 'Se', moles: 4 }, { formula: 'AsF5', moles: 3 }], tempK: 298.15, expectReacted: true, expectAnyProduct: ['As2F12Se4'] },
    { name: '4 Te + 3 AsF5 → Te4(AsF6)2 + AsF3', reactants: [{ formula: 'Te', moles: 4 }, { formula: 'AsF5', moles: 3 }], tempK: 298.15, expectReacted: true, expectAnyProduct: ['As2F12Te4'] },
    { name: '2 Au + 3 Cl2 → 2 AuCl3 (350 K)', reactants: [{ formula: 'Au', moles: 2 }, { formula: 'Cl2', moles: 3 }], tempK: 350, expectReacted: true, expectAnyProduct: ['AuCl3'] },
    { name: '2 Au + 3 Cl2 → 2 AuCl3 (420 K)', reactants: [{ formula: 'Au', moles: 2 }, { formula: 'Cl2', moles: 3 }], tempK: 420, expectReacted: true, expectAnyProduct: ['AuCl3'] },
    { name: 'Pt + 2 F2 → PtF4 (400 K)', reactants: [{ formula: 'Pt', moles: 1 }, { formula: 'F2', moles: 2 }], tempK: 400, expectReacted: true, expectAnyProduct: ['F4Pt'] },
    { name: 'Pt + 2 F2 → PtF4 (550 K)', reactants: [{ formula: 'Pt', moles: 1 }, { formula: 'F2', moles: 2 }], tempK: 550, expectReacted: true, expectAnyProduct: ['F4Pt'] },
    { name: 'Pd + Cl2 → PdCl2 (350 K)', reactants: [{ formula: 'Pd', moles: 1 }, { formula: 'Cl2', moles: 1 }], tempK: 350, expectReacted: true, expectAnyProduct: ['Cl2Pd'] },
    { name: 'Pd + Cl2 → PdCl2 (500 K)', reactants: [{ formula: 'Pd', moles: 1 }, { formula: 'Cl2', moles: 1 }], tempK: 500, expectReacted: true, expectAnyProduct: ['Cl2Pd'] },
    { name: 'Os + 2 O2 → OsO4 (400 K)', reactants: [{ formula: 'Os', moles: 1 }, { formula: 'O2', moles: 2 }], tempK: 400, expectReacted: true, expectAnyProduct: ['O4Os'] },
    { name: 'Os + 2 O2 → OsO4 (600 K)', reactants: [{ formula: 'Os', moles: 1 }, { formula: 'O2', moles: 2 }], tempK: 600, expectReacted: true, expectAnyProduct: ['O4Os'] },
    { name: 'Ir + 3 F2 → IrF6 (450 K)', reactants: [{ formula: 'Ir', moles: 1 }, { formula: 'F2', moles: 3 }], tempK: 450, expectReacted: true, expectAnyProduct: ['F6Ir'] },
    { name: 'Sb2S3 + 3 Fe → 2 Sb + 3 FeS (900 K)', reactants: [{ formula: 'Sb2S3', moles: 1 }, { formula: 'Fe', moles: 3 }], tempK: 900, expectReacted: true, expectAnyProduct: ['FeS', 'Sb'] },
    { name: 'Sb2S3 + 3 Fe → 2 Sb + 3 FeS (1100 K)', reactants: [{ formula: 'Sb2S3', moles: 1 }, { formula: 'Fe', moles: 3 }], tempK: 1100, expectReacted: true, expectAnyProduct: ['FeS', 'Sb'] },
    { name: 'Bi2O3 + 3 C → 2 Bi + 3 CO (1000 K)', reactants: [{ formula: 'Bi2O3', moles: 1 }, { formula: 'C', moles: 3 }], tempK: 1000, expectReacted: true, expectAnyProduct: ['Bi'] },
    { name: 'Bi2O3 + 3 H2 → 2 Bi + 3 H2O (700 K)', reactants: [{ formula: 'Bi2O3', moles: 1 }, { formula: 'H2', moles: 3 }], tempK: 700, expectReacted: true, expectAnyProduct: ['Bi'] },
    { name: 'Xe + 2 F2 → XeF4 (500 K)', reactants: [{ formula: 'Xe', moles: 1 }, { formula: 'F2', moles: 2 }], tempK: 500, expectReacted: true, expectAnyProduct: ['F4Xe'] },
    { name: 'Xe + F2 → XeF2 (400 K)', reactants: [{ formula: 'Xe', moles: 1 }, { formula: 'F2', moles: 1 }], tempK: 400, expectReacted: true, expectAnyProduct: ['F2Xe', 'F4Xe'] },
    { name: '2 HF + SbF5 → H2FSbF6 (298 K)', reactants: [{ formula: 'HF', moles: 2 }, { formula: 'SbF5', moles: 1 }], tempK: 298.15, expectReacted: true, expectAnyProduct: ['F7H2Sb'] },
    { name: 'Fe2O3 + 2 Al → 2 Fe + Al2O3 (铝热反应 1200 K)', reactants: [{ formula: 'Fe2O3', moles: 1 }, { formula: 'Al', moles: 2 }], tempK: 1200, expectReacted: true, expectAnyProduct: ['Al2O3', 'Fe'] },
    { name: 'Cr2O3 + 2 Al → 2 Cr + Al2O3 (铝热炼铬 1300 K)', reactants: [{ formula: 'Cr2O3', moles: 1 }, { formula: 'Al', moles: 2 }], tempK: 1300, expectReacted: true, expectAnyProduct: ['Al2O3', 'Cr'] },
    { name: 'TiCl4 + 2 Mg → Ti + 2 MgCl2 (Kroll 炼钛 1050 K)', reactants: [{ formula: 'TiCl4', moles: 1 }, { formula: 'Mg', moles: 2 }], tempK: 1050, expectReacted: true, expectAnyProduct: ['Cl2Mg', 'Ti'] },
    { name: 'ZrCl4 + 2 Mg → Zr + 2 MgCl2 (Kroll 炼锆 1050 K)', reactants: [{ formula: 'ZrCl4', moles: 1 }, { formula: 'Mg', moles: 2 }], tempK: 1050, expectReacted: true, expectAnyProduct: ['Cl2Mg', 'Zr'] },
    { name: 'WO3 + 3 H2 → WO2/W + H2O (氢还原炼钨 1100 K)', reactants: [{ formula: 'WO3', moles: 1 }, { formula: 'H2', moles: 3 }], tempK: 1100, expectReacted: true, expectAnyProduct: ['W', 'O2W'] },
    { name: 'MoO3 + 3 H2 → Mo + 3 H2O (氢还原炼钼 1000 K)', reactants: [{ formula: 'MoO3', moles: 1 }, { formula: 'H2', moles: 3 }], tempK: 1000, expectReacted: true, expectAnyProduct: ['Mo', 'MoO2'] },
    { name: 'SnO2 + 2 C → Sn + 2 CO (碳热炼锡 1200 K)', reactants: [{ formula: 'SnO2', moles: 1 }, { formula: 'C', moles: 2 }], tempK: 1200, expectReacted: true, expectAnyProduct: ['Sn'] },
    { name: 'Cu2S + O2 → 2 Cu + SO2 (火法炼铜 1300 K)', reactants: [{ formula: 'Cu2S', moles: 1 }, { formula: 'O2', moles: 1 }], tempK: 1300, expectReacted: true, expectAnyProduct: ['Cu', 'O2S'] },
    { name: 'SiO2 + 2 C → Si + 2 CO (电弧炉炼硅 2100 K)', reactants: [{ formula: 'SiO2', moles: 1 }, { formula: 'C', moles: 2 }], tempK: 2100, expectReacted: true, expectAnyProduct: ['Si', 'CSi'] },
    { name: 'CaO + 3 C → CaC2 + CO (电石炉 2500 K)', reactants: [{ formula: 'CaO', moles: 1 }, { formula: 'C', moles: 3 }], tempK: 2500, expectReacted: true, expectAnyProduct: ['C2Ca', 'CO', 'Ca'] },
    { name: '2 Ag2O → 4 Ag + O2 (热分解 600 K)', reactants: [{ formula: 'Ag2O', moles: 2 }], tempK: 600, expectReacted: true, expectAnyProduct: ['Ag'] },
    { name: '2 HgO → 2 Hg + O2 (热分解 800 K)', reactants: [{ formula: 'HgO', moles: 2 }], tempK: 800, expectReacted: true, expectAnyProduct: ['Hg'] },
    { name: 'CaCO3 → CaO + CO2 (高温煅烧 1250 K)', reactants: [{ formula: 'CaCO3', moles: 1 }], tempK: 1250, expectReacted: true, expectAnyProduct: ['CaO', 'CO2'] },
    { name: 'Mg + CO2 → MgO + C (镁在二氧化碳中燃烧 900 K)', reactants: [{ formula: 'Mg', moles: 2 }, { formula: 'CO2', moles: 1 }], tempK: 900, expectReacted: true, expectAnyProduct: ['MgO'] },
    { name: 'Na + KCl → NaCl + K (热置换钾 1100 K)', reactants: [{ formula: 'Na', moles: 1 }, { formula: 'KCl', moles: 1 }], tempK: 1100, expectReacted: false },
    { name: '2 Al + 3 Cl2 → 2 AlCl3 (450 K)', reactants: [{ formula: 'Al', moles: 2 }, { formula: 'Cl2', moles: 3 }], tempK: 450, expectReacted: true, expectAnyProduct: ['AlCl3', 'Al2Cl6'] },
    { name: 'S + 3 F2 → SF6 (350 K)', reactants: [{ formula: 'S', moles: 1 }, { formula: 'F2', moles: 3 }], tempK: 350, expectReacted: true, expectAnyProduct: ['F6S'] },
    { name: '2 P + 5 Cl2 → 2 PCl5 (350 K)', reactants: [{ formula: 'P', moles: 2 }, { formula: 'Cl2', moles: 5 }], tempK: 350, expectReacted: true, expectAnyProduct: ['Cl5P', 'Cl3P'] },
    { name: 'Si + 2 F2 → SiF4 (350 K)', reactants: [{ formula: 'Si', moles: 1 }, { formula: 'F2', moles: 2 }], tempK: 350, expectReacted: true, expectAnyProduct: ['F4Si'] },
    { name: '2 B + 3 F2 → 2 BF3 (350 K)', reactants: [{ formula: 'B', moles: 2 }, { formula: 'F2', moles: 3 }], tempK: 350, expectReacted: true, expectAnyProduct: ['BF3'] },
    { name: 'V2O5 + 5 Ca → 2 V + 5 CaO (钙热炼钒 1200 K)', reactants: [{ formula: 'V2O5', moles: 1 }, { formula: 'Ca', moles: 5 }], tempK: 1200, expectReacted: true, expectAnyProduct: ['CaO', 'V'] },
    { name: 'UF4 + 2 Mg → U + 2 MgF2 (镁热炼铀 1000 K)', reactants: [{ formula: 'UF4', moles: 1 }, { formula: 'Mg', moles: 2 }], tempK: 1000, expectReacted: true, expectAnyProduct: ['F2Mg', 'U'] },
    { name: '2 Ta + 5 Cl2 → 2 TaCl5 (500 K)', reactants: [{ formula: 'Ta', moles: 2 }, { formula: 'Cl2', moles: 5 }], tempK: 500, expectReacted: true, expectAnyProduct: ['Cl5Ta'] },
    { name: '2 Nb + 5 Cl2 → 2 NbCl5 (500 K)', reactants: [{ formula: 'Nb', moles: 2 }, { formula: 'Cl2', moles: 5 }], tempK: 500, expectReacted: true, expectAnyProduct: ['Cl5Nb'] },
    { name: '缺元素早退 PuO2', reactants: [{ formula: 'PuO2', moles: 1 }], tempK: 298.15, expectReacted: false, expectMissing: 'Pu' },
    { name: '缺元素早退 NpF6', reactants: [{ formula: 'NpF6', moles: 1 }], tempK: 298.15, expectReacted: false, expectMissing: 'Np' },
    { name: '缺元素早退 AmO2', reactants: [{ formula: 'AmO2', moles: 1 }], tempK: 298.15, expectReacted: false, expectMissing: 'Am' },
    { name: '缺元素早退 Cm2O3', reactants: [{ formula: 'Cm2O3', moles: 1 }], tempK: 298.15, expectReacted: false, expectMissing: 'Cm' },
    { name: '缺元素早退 CfCl3', reactants: [{ formula: 'CfCl3', moles: 1 }], tempK: 298.15, expectReacted: false, expectMissing: 'Cf' },
  ];
  for (const s of gemSpecs) {
    tasks.push({
      category: 'GEM-71',
      name: s.name,
      run: async () => {
        const r = await solveInorganicEquilibrium({
          reactants: s.reactants.map((x) => ({ formula: x.formula, smiles: '', moles: x.moles, title: x.formula })),
          tempK: s.tempK,
          solvent: 'neat',
        });
        const pf = r.products.map((p) => p.formula);
        let ok = r.reacted === s.expectReacted;
        if (ok && s.expectAnyProduct) ok = s.expectAnyProduct.some((ef) => pf.includes(ef));
        if (ok && s.expectMissing) ok = r.summaryZh.includes(s.expectMissing) && !r.summaryZh.includes('残差超限');
        return { ok, detail: `reacted=${r.reacted}, ΔrG=${r.deltaGKj}, prods=${pf.join('+')}` };
      },
    });
  }

  // 2. OBIGT 686 水相离子动态 E° 与 Ksp
  const e0Specs: Array<[string, string, number, number, number]> = [
    ['Fe+3', 'Fe+2', 0, 0.72, 0.82],
    ['MnO4-', 'Mn+2', 0, 1.45, 1.56],
    ['MnO4-', 'Mn+2', 7, 0.78, 0.92],
    ['MnO4-', 'Mn+2', 14, 0.12, 0.28],
    ['Au+3', 'Au', 0, 1.44, 1.56],
    ['Cr2O7-2', 'Cr+3', 0, 1.25, 1.40],
    ['Cr2O7-2', 'Cr+3', 7, 0.30, 0.48],
    ['Ag+', 'Ag', 0, 0.75, 0.84],
    ['Cu+2', 'Cu', 0, 0.30, 0.38],
    ['Cu+2', 'Cu+', 0, 0.10, 0.22],
    ['Zn+2', 'Zn', 0, -0.82, -0.71],
    ['Fe+2', 'Fe', 0, -0.50, -0.39],
    ['Pb+2', 'Pb', 0, -0.18, -0.08],
    ['Sn+4', 'Sn+2', 0, 0.10, 0.20],
    ['Hg+2', 'Hg', 0, 0.80, 0.90],
    ['AsO4-3', 'AsO3-3', 0, -0.05, 0.20],
    ['SO4-2', 'HS-', 0, 0.20, 0.35],
    ['ClO4-', 'Cl-', 0, 1.30, 1.45],
    ['NO3-', 'NH4+', 0, 0.82, 0.95],
  ];
  for (const [ox, red, ph, lo, hi] of e0Specs) {
    tasks.push({
      category: 'AQ-E0',
      name: `水相动态 E°: ${ox}/${red} (pH ${ph})`,
      run: async () => {
        const r = await deriveHalfReactionE0(ox, red, { pH: ph });
        const ok = Boolean(r && r.eAtPhVolt >= lo && r.eAtPhVolt <= hi);
        return { ok, detail: r ? `E(pH=${ph})=${r.eAtPhVolt}V [${lo}..${hi}] | ${r.equationText}` : 'NULL' };
      },
    });
  }

  const kspSpecs: Array<[string, Array<{ formula: string; coeff: number }>, number, number]> = [
    ['AgCl', [{ formula: 'Ag+', coeff: 1 }, { formula: 'Cl-', coeff: 1 }], 9.0, 10.5],
    ['AgBr', [{ formula: 'Ag+', coeff: 1 }, { formula: 'Br-', coeff: 1 }], 11.5, 13.2],
    ['AgI', [{ formula: 'Ag+', coeff: 1 }, { formula: 'I-', coeff: 1 }], 15.0, 17.0],
    ['BaSO4', [{ formula: 'Ba+2', coeff: 1 }, { formula: 'SO4-2', coeff: 1 }], 8.8, 10.8],
    ['PbI2', [{ formula: 'Pb+2', coeff: 1 }, { formula: 'I-', coeff: 2 }], 7.5, 9.0],
    ['PbSO4', [{ formula: 'Pb+2', coeff: 1 }, { formula: 'SO4-2', coeff: 1 }], 7.0, 8.8],
    ['FeS', [{ formula: 'Fe+2', coeff: 1 }, { formula: 'S-2', coeff: 1 }], 15.5, 18.5],
    ['ZnS', [{ formula: 'Zn+2', coeff: 1 }, { formula: 'S-2', coeff: 1 }], 21.0, 26.5],
    ['CaCO3', [{ formula: 'Ca+2', coeff: 1 }, { formula: 'CO3-2', coeff: 1 }], 7.5, 9.5],
    ['SrSO4', [{ formula: 'Sr+2', coeff: 1 }, { formula: 'SO4-2', coeff: 1 }], 5.5, 7.5],
  ];
  for (const [solid, ions, lo, hi] of kspSpecs) {
    tasks.push({
      category: 'AQ-KSP',
      name: `水相动态 Ksp: ${solid}`,
      run: async () => {
        const k = await deriveSolubilityKsp(solid, ions);
        const ok = Boolean(k && k.pKsp >= lo && k.pKsp <= hi);
        return { ok, detail: k ? `pKsp=${k.pKsp} [${lo}..${hi}]` : 'NULL' };
      },
    });
  }

  // 3. 物理描述符溶剂冲突（Gutmann DN × 路易斯酸性 + 动力学屏蔽负例）
  const nS = makeNode('s0', '硫', '[S]');
  const solvSpecs: Array<[string, string, 'dmso' | 'dmf' | 'dcm' | 'toluene' | 'hexane', boolean]> = [
    ['AsF5', 'F[As](F)(F)(F)F', 'dmso', true],
    ['AsF5', 'F[As](F)(F)(F)F', 'dmf', true],
    ['AsF5', 'F[As](F)(F)(F)F', 'dcm', false],
    ['AsF5', 'F[As](F)(F)(F)F', 'hexane', false],
    ['SbF5', 'F[Sb](F)(F)(F)F', 'dmso', true],
    ['SbF5', 'F[Sb](F)(F)(F)F', 'dmf', true],
    ['SbF5', 'F[Sb](F)(F)(F)F', 'dcm', false],
    ['BF3', 'FB(F)F', 'dmso', true],
    ['BF3', 'FB(F)F', 'dmf', true],
    ['BF3', 'FB(F)F', 'toluene', false],
    ['AlCl3', 'Cl[Al](Cl)Cl', 'dmso', true],
    ['AlCl3', 'Cl[Al](Cl)Cl', 'dmf', true],
    ['TiCl4', 'Cl[Ti](Cl)(Cl)Cl', 'dmso', true],
    ['GeCl4', 'Cl[Ge](Cl)(Cl)Cl', 'dmso', true],
    ['SnCl4', 'Cl[Sn](Cl)(Cl)Cl', 'dmso', true],
    ['POCl3', 'O=P(Cl)(Cl)Cl', 'dmso', true],
    ['SOCl2', 'O=S(Cl)Cl', 'dmso', true],
    ['SF6', 'FS(F)(F)(F)(F)F', 'dmso', false],
    ['SF6', 'FS(F)(F)(F)(F)F', 'dmf', false],
    ['SF6', 'FS(F)(F)(F)(F)F', 'dcm', false],
  ];
  for (const [label, smi, solv, expectHit] of solvSpecs) {
    tasks.push({
      category: 'SOLV-PHYS',
      name: `溶剂冲突物理判定: ${label} in ${solv.toUpperCase()}`,
      run: async () => {
        const nR = makeNode('r', label, smi);
        const rep = inspectSolventReagentConflicts([nR, nS], solv, 298.15);
        const hit = Boolean(rep);
        return { ok: hit === expectHit, detail: `conflict=${hit} (expect ${expectHit})` };
      },
    });
  }

  // 4. Jenkins–Glasser VBT 库外新型离子盐实时估算
  const vbtSpecs: Array<{
    name: string;
    salt: string;
    ions: Array<{ formula: string; charge: number; count: number; gasHfKj?: number }>;
  }> = [
    { name: 'VBT S19(AsF6)2', salt: 'S19(AsF6)2', ions: [{ formula: 'S19', charge: 2, count: 1, gasHfKj: 1520 }, { formula: 'AsF6', charge: -1, count: 2, gasHfKj: -1750 }] },
    { name: 'VBT [S20][B12Cl12]', salt: 'S20B12Cl12', ions: [{ formula: 'S20', charge: 2, count: 1 }, { formula: 'B12Cl12', charge: -2, count: 1 }] },
    { name: 'VBT S8(AsF6)2', salt: 'S8(AsF6)2', ions: [{ formula: 'S8', charge: 2, count: 1, gasHfKj: 1690 }, { formula: 'AsF6', charge: -1, count: 2, gasHfKj: -1750 }] },
    { name: 'VBT S4(AsF6)2', salt: 'S4(AsF6)2', ions: [{ formula: 'S4', charge: 2, count: 1, gasHfKj: 1850 }, { formula: 'AsF6', charge: -1, count: 2, gasHfKj: -1750 }] },
    { name: 'VBT Se4(AsF6)2', salt: 'Se4(AsF6)2', ions: [{ formula: 'Se4', charge: 2, count: 1 }, { formula: 'AsF6', charge: -1, count: 2 }] },
    { name: 'VBT Te4(AsF6)2', salt: 'Te4(AsF6)2', ions: [{ formula: 'Te4', charge: 2, count: 1 }, { formula: 'AsF6', charge: -1, count: 2 }] },
    { name: 'VBT O2(PtF6)', salt: 'O2PtF6', ions: [{ formula: 'O2', charge: 1, count: 1 }, { formula: 'PtF6', charge: -1, count: 1 }] },
    { name: 'VBT XeF(Sb2F11)', salt: 'XeFSb2F11', ions: [{ formula: 'XeF', charge: 1, count: 1 }, { formula: 'Sb2F11', charge: -1, count: 1 }] },
    { name: 'VBT N5(AsF6)', salt: 'N5AsF6', ions: [{ formula: 'N5', charge: 1, count: 1 }, { formula: 'AsF6', charge: -1, count: 1 }] },
    { name: 'VBT I2(Sb2F11)', salt: 'I2Sb2F11', ions: [{ formula: 'I2', charge: 1, count: 1 }, { formula: 'Sb2F11', charge: -1, count: 1 }] },
  ];
  for (const vs of vbtSpecs) {
    tasks.push({
      category: 'VBT',
      name: vs.name,
      run: async () => {
        const est = await estimateVbtSaltThermoWasm({ saltFormula: vs.salt, ions: vs.ions, tempK: 298.15 });
        const ok = est.formulaUnitVolumeNm3 > 0.05 && est.uPotKj > 300 && est.s298J > 50;
        return { ok, detail: `Vm=${est.formulaUnitVolumeNm3}, U_POT=${est.uPotKj}, S298=${est.s298J}` };
      },
    });
  }

  // 5. 简化版 ADCR (MD/CD) 反应网络探索
  const adcrSpecs: Array<[string, string[]]> = [
    ['ADCR 丙酮 + 氨', ['CC(=O)C', 'N']],
    ['ADCR 甲醛 + 水', ['C=O', 'O']],
    ['ADCR 乙醛 + 氰化氢', ['CC=O', 'C#N']],
    ['ADCR 乙酰氯 + 甲醇', ['CC(=O)Cl', 'CO']],
    ['ADCR 乙酰氯 + 氨', ['CC(=O)Cl', 'N']],
    ['ADCR 三氟化硼 + 氨', ['FB(F)F', 'N']],
    ['ADCR 二氧化碳 + 氨', ['O=C=O', 'N']],
    ['ADCR 丙酮 + 氰化氢', ['CC(=O)C', 'C#N']],
  ];
  for (const [label, smis] of adcrSpecs) {
    tasks.push({
      category: 'ADCR',
      name: label,
      run: async () => {
        const graphs = smis.map((s, i) => makeNode(`a${i}`, `r${i}`, s).graph);
        const res = await runAdcrExploreWasm({ reactants: graphs, maxSteps: 2, energyCutoffKj: 240, tempK: 298.15, maxPaths: 8 });
        const ok = res.activeAtoms.length >= 2 && res.nodes.length >= 2 && res.edges.length >= 1 && res.edges[0].energyProfileKj.length === 8;
        return { ok, detail: `nodes=${res.nodes.length}, edges=${res.edges.length}, minEa=${res.edges[0]?.barrierKj}` };
      },
    });
  }

  // 6. 逆合成战略断键（含新增还原胺化 + 硅醚保护基）
  const retroSpecs: Array<[string, string, string]> = [
    ['逆合成: 苯甲酰胺 (酰胺断键)', 'NC(=O)c1ccccc1', 'C-N'],
    ['逆合成: 乙酸乙酯 (酯断键)', 'CCOC(=O)C', 'C-O'],
    ['逆合成: N-苄基乙胺 (还原胺化)', 'CCNCc1ccccc1', 'C-N'],
    ['逆合成: 三甲基硅氧基乙烷 (硅醚保护基)', 'CCO[Si](C)(C)C', 'C-O'],
    ['逆合成: 联苯 (Suzuki 偶联)', 'c1ccc(-c2ccccc2)cc1', 'C-C'],
    ['逆合成: 吲哚 (Fischer 关环)', 'c1ccc2[nH]ccc2c1', 'Heterocycle'],
    ['逆合成: 吡唑 (Knorr 缩合)', 'c1cn[nH]c1', 'Heterocycle'],
    ['逆合成: 嘧啶 (Pinner 缩合)', 'c1cncnc1', 'Heterocycle'],
    ['逆合成: 苯乙醚 (Williamson 成醚)', 'CCOc1ccccc1', 'C-O'],
    ['逆合成: 苯乙醇 (FGI 羰基还原)', 'OCc1ccccc1', 'FGI'],
  ];
  for (const [label, smi, expectCat] of retroSpecs) {
    tasks.push({
      category: 'RETRO',
      name: label,
      run: async () => {
        const g = makeNode('rt', label, smi).graph;
        const routes = planRetrosynthesis(g);
        const ok = routes.length > 0 && routes.some((r) => r.category === expectCat);
        return { ok, detail: `routes=${routes.length}, cats=${routes.map((r) => r.category).join(',')}` };
      },
    });
  }

  // 7. 同系物/多取代参数化计量兜底
  const familySpecs: Array<[string, string[], string]> = [
    ['参数化同系物: S + AsF5', ['S', 'AsF5'], 'polyatomic_homolog'],
    ['参数化同系物: S + SbF5', ['S', 'SbF5'], 'polyatomic_homolog'],
    ['参数化同系物: Se + AsF5', ['Se', 'AsF5'], 'polyatomic_homolog'],
    ['参数化同系物: Te + AsF5', ['Te', 'AsF5'], 'polyatomic_homolog'],
    ['参数化多取代: CH4 + Cl2', ['CH4', 'Cl2'], 'poly_substitution'],
    ['参数化多取代: C6H6 + Br2', ['C6H6', 'Br2'], 'poly_substitution'],
  ];
  for (const [label, forms, expectKind] of familySpecs) {
    tasks.push({
      category: 'FAMILY',
      name: label,
      run: async () => {
        const fam = buildHomologousFamilyFallback({ reactantFormulas: forms });
        const ok = Boolean(fam && fam.kind === expectKind && fam.parametricEquation.length > 5);
        return { ok, detail: fam ? fam.parametricEquation : 'NULL' };
      },
    });
  }

  return tasks;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  const pool = buildFullPool();
  const seed = process.env.SEED ? Number(process.env.SEED) : Date.now() & 0xffffffff;
  const rng = mulberry32(seed);
  // Fisher–Yates 随机洗牌并抽取 100 题
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const sample = shuffled.slice(0, 100);

  console.log(`=== Carbene v1.1.0 随机 100 题冷门反应基准 (pool=${pool.length}, sample=${sample.length}, seed=${seed}) ===`);
  let pass = 0;
  let fail = 0;
  const byCat: Record<string, { pass: number; fail: number }> = {};

  for (let i = 0; i < sample.length; i++) {
    const t = sample[i];
    if (!byCat[t.category]) byCat[t.category] = { pass: 0, fail: 0 };
    try {
      const res = await t.run();
      if (res.ok) {
        pass++;
        byCat[t.category].pass++;
      } else {
        fail++;
        byCat[t.category].fail++;
        console.log(`FAIL [${i + 1}] (${t.category}) ${t.name} -> ${res.detail}`);
      }
    } catch (e) {
      fail++;
      byCat[t.category].fail++;
      console.log(`ERR  [${i + 1}] (${t.category}) ${t.name} -> ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  console.log('\n--- 分类统计 ---');
  for (const [cat, st] of Object.entries(byCat)) {
    console.log(`  ${cat.padEnd(10)} : ${st.pass}/${st.pass + st.fail} PASS`);
  }
  console.log(`\nRANDOM_100_BENCH TOTAL=${sample.length} | PASS=${pass} | FAIL=${fail} | SEED=${seed}`);
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
