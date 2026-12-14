import { analyzeGraphLocal, computeSummary } from './localKernel';
import type { CanvasNode, ChemGraph } from './types';
import type { SandboxDeductionResult } from './universalReactionSandbox';

export interface HalfReactionSpec {
  id: string;
  /** 标准还原电势 E° (V vs SHE, 298 K) */
  e0Volt: number;
  /** 该半反应转移电子数 */
  electrons: number;
  /** 氧化态物种显示名 / 化学式 / 化学计量系数 */
  oxLabel: string;
  oxFormula: string;
  oxCoeffInHalf: number;
  /** 还原态物种显示名 / 化学式 / 化学计量系数 */
  redLabel: string;
  redFormula: string;
  redCoeffInHalf: number;
  /** 用于匹配氧化态与还原态的关键字及分子式 */
  oxPatterns: string[];
  redPatterns: string[];
  /** 实验现象 / 颜色提示 */
  phenomenon: string;
  /** 生成氧化态 / 还原态节点图 */
  buildOxGraph: () => ChemGraph;
  buildRedGraph: () => ChemGraph;
}

function makeSpeciesGraph(
  id: string,
  atoms: Array<{
    id: number;
    z: number;
    x: number;
    y: number;
    formal_charge?: number;
    lone_pairs?: number;
    radical_electrons?: number;
    implicit_h?: number;
  }>,
  bonds: Array<{ id: number; from: number; to: number; order: number }> = [],
  explicitH = true
): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      formal_charge: a.formal_charge ?? 0,
      lone_pairs: a.lone_pairs ?? 0,
      radical_electrons: a.radical_electrons ?? 0,
      implicit_h: a.implicit_h ?? 0,
      isotope: null,
      pos_2d: [a.x, a.y],
      pos_3d: null,
    })),
    bonds: bonds.map((b) => ({
      id: b.id,
      from: b.from,
      to: b.to,
      order: b.order,
      stereo: 'None',
    })),
    overlays: {
      partial_charges: [],
      charge_source: 'GasteigerL1',
      fukui_nucleophilic: null,
      fukui_electrophilic: null,
      hbd_atoms: [],
      hba_atoms: [],
      diagnostics: [],
    },
  };
  return analyzeGraphLocal(raw, !explicitH).graph;
}

function singleAtomIon(id: string, z: number, charge = 0, lonePairs = 0): ChemGraph {
  return makeSpeciesGraph(id, [
    { id: 1, z, x: 260, y: 190, formal_charge: charge, lone_pairs: lonePairs, implicit_h: 0 },
  ]);
}

function diatomicHalogen(id: string, z: number): ChemGraph {
  return makeSpeciesGraph(
    id,
    [
      { id: 1, z, x: 222, y: 190, lone_pairs: 3 },
      { id: 2, z, x: 298, y: 190, lone_pairs: 3 },
    ],
    [{ id: 1, from: 1, to: 2, order: 1 }]
  );
}

function permanganateGraph(id: string): ChemGraph {
  return makeSpeciesGraph(
    id,
    [
      { id: 1, z: 25, x: 260, y: 190, formal_charge: 0 },
      { id: 2, z: 8, x: 260, y: 120, lone_pairs: 2 },
      { id: 3, z: 8, x: 330, y: 190, lone_pairs: 2 },
      { id: 4, z: 8, x: 260, y: 260, lone_pairs: 2 },
      { id: 5, z: 8, x: 190, y: 190, formal_charge: -1, lone_pairs: 3 },
    ],
    [
      { id: 1, from: 1, to: 2, order: 2 },
      { id: 2, from: 1, to: 3, order: 2 },
      { id: 3, from: 1, to: 4, order: 2 },
      { id: 4, from: 1, to: 5, order: 1 },
    ]
  );
}

function perchlorateOrHypoGraph(id: string, oxCount: number): ChemGraph {
  if (oxCount === 1) {
    return makeSpeciesGraph(
      id,
      [
        { id: 1, z: 17, x: 225, y: 190, lone_pairs: 3 },
        { id: 2, z: 8, x: 295, y: 190, formal_charge: -1, lone_pairs: 3 },
      ],
      [{ id: 1, from: 1, to: 2, order: 1 }]
    );
  }
  return singleAtomIon(id, 17, -1, 4);
}

/**
 * 常用标准电极电势半反应表（298 K, 1 M, vs SHE）
 * 支持学生与科研人员直接拖放金属/非金属/离子卡片自动配平并计算 ΔE° 与 ΔG°。
 */
export const STANDARD_HALF_REACTIONS: HalfReactionSpec[] = [
  {
    id: 'mno4_mn2',
    e0Volt: 1.51,
    electrons: 5,
    oxLabel: '高锰酸根 MnO₄⁻',
    oxFormula: 'MnO4-',
    oxCoeffInHalf: 1,
    redLabel: '锰离子 Mn²⁺',
    redFormula: 'Mn2+',
    redCoeffInHalf: 1,
    oxPatterns: ['mno4-', 'kmno4', '高锰酸', 'permanganate'],
    redPatterns: ['mn2+', 'mnso4', 'mncl2', '二价锰'],
    phenomenon: '紫红色 MnO₄⁻ 溶液褪为近无色/极浅粉 Mn²⁺',
    buildOxGraph: () => permanganateGraph('redox-mno4'),
    buildRedGraph: () => singleAtomIon('redox-mn2', 25, 2, 0),
  },
  {
    id: 'cr2o7_cr3',
    e0Volt: 1.33,
    electrons: 6,
    oxLabel: '重铬酸根 Cr₂O₇²⁻',
    oxFormula: 'Cr2O7^2-',
    oxCoeffInHalf: 1,
    redLabel: '铬离子 Cr³⁺',
    redFormula: 'Cr3+',
    redCoeffInHalf: 2,
    oxPatterns: ['cr2o7', 'k2cr2o7', '重铬酸', 'dichromate'],
    redPatterns: ['cr3+', 'crcl3', '三价铬'],
    phenomenon: '橙红色 Cr₂O₇²⁻ 转为亮绿色 Cr³⁺ 溶液',
    buildOxGraph: () =>
      makeSpeciesGraph(
        'redox-cr2o7',
        [
          { id: 1, z: 24, x: 188, y: 190 },
          { id: 2, z: 8, x: 260, y: 190, lone_pairs: 2 },
          { id: 3, z: 24, x: 332, y: 190 },
          { id: 4, z: 8, x: 146, y: 130, lone_pairs: 2 },
          { id: 5, z: 8, x: 146, y: 250, formal_charge: -1, lone_pairs: 3 },
          { id: 6, z: 8, x: 374, y: 130, lone_pairs: 2 },
          { id: 7, z: 8, x: 374, y: 250, formal_charge: -1, lone_pairs: 3 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 1 },
          { id: 2, from: 2, to: 3, order: 1 },
          { id: 3, from: 1, to: 4, order: 2 },
          { id: 4, from: 1, to: 5, order: 1 },
          { id: 5, from: 3, to: 6, order: 2 },
          { id: 6, from: 3, to: 7, order: 1 },
        ]
      ),
    buildRedGraph: () => singleAtomIon('redox-cr3', 24, 3, 0),
  },
  {
    id: 'cl2_cl',
    e0Volt: 1.36,
    electrons: 2,
    oxLabel: '氯气 Cl₂',
    oxFormula: 'Cl2',
    oxCoeffInHalf: 1,
    redLabel: '氯离子 Cl⁻',
    redFormula: 'Cl-',
    redCoeffInHalf: 2,
    oxPatterns: ['cl2', '氯气', 'chlorine'],
    redPatterns: ['cl-', 'nacl', 'kcl', '氯离子', '氯化钠'],
    phenomenon: '黄绿色 Cl₂ 被还原为无色 Cl⁻',
    buildOxGraph: () => diatomicHalogen('redox-cl2', 17),
    buildRedGraph: () => singleAtomIon('redox-cl-', 17, -1, 4),
  },
  {
    id: 'br2_br',
    e0Volt: 1.07,
    electrons: 2,
    oxLabel: '溴单质 Br₂',
    oxFormula: 'Br2',
    oxCoeffInHalf: 1,
    redLabel: '溴离子 Br⁻',
    redFormula: 'Br-',
    redCoeffInHalf: 2,
    oxPatterns: ['br2', '液溴', '溴水', 'bromine'],
    redPatterns: ['br-', 'nabr', 'kbr', '溴离子', '溴化钠'],
    phenomenon: '红棕色 Br₂ 褪色或由 Br⁻ 氧化析出橙红溴水',
    buildOxGraph: () => diatomicHalogen('redox-br2', 35),
    buildRedGraph: () => singleAtomIon('redox-br-', 35, -1, 4),
  },
  {
    id: 'ag_plus_ag',
    e0Volt: 0.80,
    electrons: 1,
    oxLabel: '银离子 Ag⁺',
    oxFormula: 'Ag+',
    oxCoeffInHalf: 1,
    redLabel: '单质银 Ag',
    redFormula: 'Ag',
    redCoeffInHalf: 1,
    oxPatterns: ['ag+', 'agno3', '硝酸银', '银离子'],
    redPatterns: ['银单质', '单质银', 'silver(0)'],
    phenomenon: '溶液析出银白色金属银或银镜附着',
    buildOxGraph: () => singleAtomIon('redox-ag+', 47, 1, 0),
    buildRedGraph: () => singleAtomIon('redox-ag', 47, 0, 0),
  },
  {
    id: 'fe3_fe2',
    e0Volt: 0.77,
    electrons: 1,
    oxLabel: '三价铁离子 Fe³⁺',
    oxFormula: 'Fe3+',
    oxCoeffInHalf: 1,
    redLabel: '二价铁离子 Fe²⁺',
    redFormula: 'Fe2+',
    redCoeffInHalf: 1,
    oxPatterns: ['fe3+', 'fecl3', 'fe2(so4)3', '三氯化铁', '铁离子'],
    redPatterns: ['fe2+', 'feso4', 'fecl2', '亚铁'],
    phenomenon: '棕黄色 Fe³⁺ 与浅绿色 Fe²⁺ 之间电子转移',
    buildOxGraph: () => singleAtomIon('redox-fe3', 26, 3, 0),
    buildRedGraph: () => singleAtomIon('redox-fe2', 26, 2, 0),
  },
  {
    id: 'i2_i',
    e0Volt: 0.54,
    electrons: 2,
    oxLabel: '碘单质 I₂',
    oxFormula: 'I2',
    oxCoeffInHalf: 1,
    redLabel: '碘离子 I⁻',
    redFormula: 'I-',
    redCoeffInHalf: 2,
    oxPatterns: ['i2', '碘单质', 'iodine'],
    redPatterns: ['i-', 'ki', 'nai', '碘化钾', '碘化钠', '碘离子'],
    phenomenon: '无色 I⁻ 被氧化生成棕黄色 I₂（遇淀粉变蓝）',
    buildOxGraph: () => diatomicHalogen('redox-i2', 53),
    buildRedGraph: () => singleAtomIon('redox-i-', 53, -1, 4),
  },
  {
    id: 'cu2_cu',
    e0Volt: 0.34,
    electrons: 2,
    oxLabel: '铜离子 Cu²⁺',
    oxFormula: 'Cu2+',
    oxCoeffInHalf: 1,
    redLabel: '单质铜 Cu',
    redFormula: 'Cu',
    redCoeffInHalf: 1,
    oxPatterns: ['cu2+', 'cuso4', 'cucl2', '硫酸铜', '氯化铜', '铜离子'],
    redPatterns: ['铜单质', '金属铜', '单质铜', '铜片'],
    phenomenon: '天蓝色 Cu²⁺ 溶液与紫红色单质铜之间的置换',
    buildOxGraph: () => singleAtomIon('redox-cu2', 29, 2, 0),
    buildRedGraph: () => singleAtomIon('redox-cu', 29, 0, 0),
  },
  {
    id: 's4o6_s2o3',
    e0Volt: 0.08,
    electrons: 2,
    oxLabel: '连四硫酸根 S₄O₆²⁻',
    oxFormula: 'S4O6^2-',
    oxCoeffInHalf: 1,
    redLabel: '硫代硫酸根 S₂O₃²⁻',
    redFormula: 'S2O3^2-',
    redCoeffInHalf: 2,
    oxPatterns: ['s4o6', '连四硫酸'],
    redPatterns: ['s2o3', 'na2s2o3', '硫代硫酸钠', '海波'],
    phenomenon: '碘量法滴定标志反应：S₂O₃²⁻ 将 I₂ 还原并使棕色迅速褪去',
    buildOxGraph: () => singleAtomIon('redox-s4o6', 16, -2, 2),
    buildRedGraph: () =>
      makeSpeciesGraph(
        'redox-s2o3',
        [
          { id: 1, z: 16, x: 260, y: 190 },
          { id: 2, z: 16, x: 260, y: 120, lone_pairs: 2 },
          { id: 3, z: 8, x: 196, y: 226, formal_charge: -1, lone_pairs: 3 },
          { id: 4, z: 8, x: 324, y: 226, formal_charge: -1, lone_pairs: 3 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 1, to: 3, order: 1 },
          { id: 3, from: 1, to: 4, order: 1 },
        ]
      ),
  },
  {
    id: 'h_plus_h2',
    e0Volt: 0.0,
    electrons: 2,
    oxLabel: '氢离子 H⁺ (质子酸)',
    oxFormula: 'H+',
    oxCoeffInHalf: 2,
    redLabel: '氢气 H₂↑',
    redFormula: 'H2',
    redCoeffInHalf: 1,
    oxPatterns: ['h+', 'hcl', 'h2so4', '盐酸', '硫酸', '稀酸', '质子'],
    redPatterns: ['h2', '氢气'],
    phenomenon: '产生无色气泡并释放可燃氢气 H₂↑',
    buildOxGraph: () => singleAtomIon('redox-h+', 1, 1, 0),
    buildRedGraph: () =>
      makeSpeciesGraph(
        'redox-h2',
        [
          { id: 1, z: 1, x: 230, y: 190 },
          { id: 2, z: 1, x: 290, y: 190 },
        ],
        [{ id: 1, from: 1, to: 2, order: 1 }]
      ),
  },
  {
    id: 'pb2_pb',
    e0Volt: -0.13,
    electrons: 2,
    oxLabel: '铅离子 Pb²⁺',
    oxFormula: 'Pb2+',
    oxCoeffInHalf: 1,
    redLabel: '单质铅 Pb',
    redFormula: 'Pb',
    redCoeffInHalf: 1,
    oxPatterns: ['pb2+', 'pb(no3)2', '铅离子'],
    redPatterns: ['金属铅', '单质铅'],
    phenomenon: '金属铅表面氧化还原置换',
    buildOxGraph: () => singleAtomIon('redox-pb2', 82, 2, 0),
    buildRedGraph: () => singleAtomIon('redox-pb', 82, 0, 0),
  },
  {
    id: 'ni2_ni',
    e0Volt: -0.25,
    electrons: 2,
    oxLabel: '镍离子 Ni²⁺',
    oxFormula: 'Ni2+',
    oxCoeffInHalf: 1,
    redLabel: '单质镍 Ni',
    redFormula: 'Ni',
    redCoeffInHalf: 1,
    oxPatterns: ['ni2+', 'niso4', 'nicl2', '镍离子'],
    redPatterns: ['金属镍', '单质镍'],
    phenomenon: '翠绿色 Ni²⁺ 溶液参与置换反应',
    buildOxGraph: () => singleAtomIon('redox-ni2', 28, 2, 0),
    buildRedGraph: () => singleAtomIon('redox-ni', 28, 0, 0),
  },
  {
    id: 'fe2_fe',
    e0Volt: -0.44,
    electrons: 2,
    oxLabel: '亚铁离子 Fe²⁺',
    oxFormula: 'Fe2+',
    oxCoeffInHalf: 1,
    redLabel: '单质铁 Fe',
    redFormula: 'Fe',
    redCoeffInHalf: 1,
    oxPatterns: ['fe2+', 'feso4', '亚铁离子'],
    redPatterns: ['铁粉', '铁片', '单质铁', '金属铁'],
    phenomenon: '单质铁溶解生成浅绿色 Fe²⁺ 溶液',
    buildOxGraph: () => singleAtomIon('redox-fe2-ox', 26, 2, 0),
    buildRedGraph: () => singleAtomIon('redox-fe0', 26, 0, 0),
  },
  {
    id: 'zn2_zn',
    e0Volt: -0.76,
    electrons: 2,
    oxLabel: '锌离子 Zn²⁺',
    oxFormula: 'Zn2+',
    oxCoeffInHalf: 1,
    redLabel: '单质锌 Zn',
    redFormula: 'Zn',
    redCoeffInHalf: 1,
    oxPatterns: ['zn2+', 'znso4', 'zncl2', '硫酸锌', '氯化锌', '锌离子'],
    redPatterns: ['锌粒', '锌片', '锌粉', '单质锌', '金属锌'],
    phenomenon: '活泼金属锌溶解生成无色 Zn²⁺，强还原驱动置换',
    buildOxGraph: () => singleAtomIon('redox-zn2', 30, 2, 0),
    buildRedGraph: () => singleAtomIon('redox-zn0', 30, 0, 0),
  },
  {
    id: 'al3_al',
    e0Volt: -1.66,
    electrons: 3,
    oxLabel: '铝离子 Al³⁺',
    oxFormula: 'Al3+',
    oxCoeffInHalf: 1,
    redLabel: '单质铝 Al',
    redFormula: 'Al',
    redCoeffInHalf: 1,
    oxPatterns: ['al3+', 'alcl3', '铝离子'],
    redPatterns: ['铝箔', '铝粉', '单质铝', '金属铝'],
    phenomenon: '金属铝发生三电子强还原转移',
    buildOxGraph: () => singleAtomIon('redox-al3', 13, 3, 0),
    buildRedGraph: () => singleAtomIon('redox-al0', 13, 0, 0),
  },
  {
    id: 'mg2_mg',
    e0Volt: -2.37,
    electrons: 2,
    oxLabel: '镁离子 Mg²⁺',
    oxFormula: 'Mg2+',
    oxCoeffInHalf: 1,
    redLabel: '单质镁 Mg',
    redFormula: 'Mg',
    redCoeffInHalf: 1,
    oxPatterns: ['mg2+', 'mgcl2', 'mgso4', '镁离子'],
    redPatterns: ['镁条', '镁带', '镁粉', '单质镁', '金属镁'],
    phenomenon: '强还原性镁条剧烈反应放出热量',
    buildOxGraph: () => singleAtomIon('redox-mg2', 12, 2, 0),
    buildRedGraph: () => singleAtomIon('redox-mg0', 12, 0, 0),
  },
  {
    id: 'clo_cl',
    e0Volt: 0.89,
    electrons: 2,
    oxLabel: '次氯酸根 ClO⁻',
    oxFormula: 'ClO-',
    oxCoeffInHalf: 1,
    redLabel: '氯离子 Cl⁻',
    redFormula: 'Cl-',
    redCoeffInHalf: 1,
    oxPatterns: ['clo-', 'naclo', '次氯酸'],
    redPatterns: [],
    phenomenon: '次氯酸根强氧化剂漂白与氧化反应',
    buildOxGraph: () => perchlorateOrHypoGraph('redox-clo', 1),
    buildRedGraph: () => singleAtomIon('redox-cl-hypo', 17, -1, 4),
  },
];

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return Math.max(1, x);
}

function lcm(a: number, b: number): number {
  return Math.round((a * b) / gcd(a, b));
}

function matchHalfSpecies(node: CanvasNode): {
  spec: HalfReactionSpec;
  role: 'ox' | 'red';
} | null {
  const sum = computeSummary(node.graph);
  const formulaLower = sum.formula.toLowerCase();
  const titleLower = node.title.toLowerCase();
  const combined = `${titleLower} ${formulaLower} ${node.notes.toLowerCase()}`;

  // 1. 精确单原子 / 双原子图特征优先（避免 Zn 与 Zn²⁺、Cu 与 Cu²⁺、Cl₂ 与 Cl⁻ 混淆）
  if (node.graph.atoms.length === 1) {
    const a = node.graph.atoms[0];
    const zToHalfId: Record<number, string> = {
      1: 'h_plus_h2',
      12: 'mg2_mg',
      13: 'al3_al',
      17: 'cl2_cl',
      24: 'cr2o7_cr3',
      25: 'mno4_mn2',
      26: 'fe2_fe',
      28: 'ni2_ni',
      29: 'cu2_cu',
      30: 'zn2_zn',
      35: 'br2_br',
      47: 'ag_plus_ag',
      53: 'i2_i',
      82: 'pb2_pb',
    };
    // Fe³⁺ / Fe²⁺ 特判
    if (a.atomic_num === 26 && a.formal_charge === 3) {
      const spec = STANDARD_HALF_REACTIONS.find((s) => s.id === 'fe3_fe2')!;
      return { spec, role: 'ox' };
    }
    if (a.atomic_num === 26 && a.formal_charge === 2) {
      // Fe²⁺ 默认同时匹配；具体配对时按电势高低选择角色
      const spec = STANDARD_HALF_REACTIONS.find((s) => s.id === 'fe2_fe')!;
      return { spec, role: 'ox' };
    }
    if (a.atomic_num === 17 && a.formal_charge === -1) {
      return { spec: STANDARD_HALF_REACTIONS.find((s) => s.id === 'cl2_cl')!, role: 'red' };
    }
    if (a.atomic_num === 35 && a.formal_charge === -1) {
      return { spec: STANDARD_HALF_REACTIONS.find((s) => s.id === 'br2_br')!, role: 'red' };
    }
    if (a.atomic_num === 53 && a.formal_charge === -1) {
      return { spec: STANDARD_HALF_REACTIONS.find((s) => s.id === 'i2_i')!, role: 'red' };
    }
    const hid = zToHalfId[a.atomic_num];
    if (hid) {
      const spec = STANDARD_HALF_REACTIONS.find((s) => s.id === hid)!;
      if (a.formal_charge > 0) return { spec, role: 'ox' };
      if (a.formal_charge === 0 && a.atomic_num !== 1) return { spec, role: 'red' };
    }
  }

  // 2. 双原子卤素 / H2 / HCl
  if (node.graph.atoms.length === 2) {
    const zs = node.graph.atoms.map((a) => a.atomic_num);
    if (zs[0] === 17 && zs[1] === 17) {
      return { spec: STANDARD_HALF_REACTIONS.find((s) => s.id === 'cl2_cl')!, role: 'ox' };
    }
    if (zs[0] === 35 && zs[1] === 35) {
      return { spec: STANDARD_HALF_REACTIONS.find((s) => s.id === 'br2_br')!, role: 'ox' };
    }
    if (zs[0] === 53 && zs[1] === 53) {
      return { spec: STANDARD_HALF_REACTIONS.find((s) => s.id === 'i2_i')!, role: 'ox' };
    }
    if (zs.includes(1) && (zs.includes(17) || zs.includes(35))) {
      return { spec: STANDARD_HALF_REACTIONS.find((s) => s.id === 'h_plus_h2')!, role: 'ox' };
    }
  }

  // 3. 关键字 / 分子式模式匹配
  for (const spec of STANDARD_HALF_REACTIONS) {
    if (spec.oxPatterns.some((pat) => combined.includes(pat))) {
      return { spec, role: 'ox' };
    }
    if (spec.redPatterns.some((pat) => combined.includes(pat))) {
      return { spec, role: 'red' };
    }
  }

  // 单元素英文名边界匹配（如 "Cu", "Zn", "Fe", "Ag"）
  const bareMetalMap: Array<[RegExp, string]> = [
    [/\bzn\b|^锌$/i, 'zn2_zn'],
    [/\bcu\b|^铜$/i, 'cu2_cu'],
    [/\bfe\b|^铁$/i, 'fe2_fe'],
    [/\bag\b|^银$/i, 'ag_plus_ag'],
    [/\bmg\b|^镁$/i, 'mg2_mg'],
    [/\bal\b|^铝$/i, 'al3_al'],
    [/\bni\b|^镍$/i, 'ni2_ni'],
    [/\bpb\b|^铅$/i, 'pb2_pb'],
  ];
  for (const [re, hid] of bareMetalMap) {
    if (re.test(titleLower) || re.test(formulaLower)) {
      const spec = STANDARD_HALF_REACTIONS.find((s) => s.id === hid)!;
      if (/[23]\+|²⁺|³⁺|\+/.test(node.title)) {
        return { spec, role: 'ox' };
      }
      return { spec, role: 'red' };
    }
  }

  return null;
}

export interface RedoxPairEvaluation {
  matched: boolean;
  spontaneous: boolean;
  cathode: HalfReactionSpec;
  anode: HalfReactionSpec;
  deltaE0Volt: number;
  deltaG0KjMol: number;
  electronsTransferred: number;
  balancedEquation: string;
  cathodeNodeRoleIndex: 0 | 1;
  anodeNodeRoleIndex: 0 | 1;
  cathodeReactantCoeff: number;
  anodeReactantCoeff: number;
  cathodeProductCoeff: number;
  anodeProductCoeff: number;
  verdictSummary: string;
  deduction: SandboxDeductionResult;
}

/**
 * 标准电极电势与半反应法氧化还原推演引擎：
 * - 自动匹配两侧半反应（氧化态物种 + 还原态物种）
 * - 用最小公倍数精确配平转移电子数与离子方程式系数
 * - 计算标准电动势 ΔE° = E°(正极/还原) - E°(负极/氧化) 与 ΔG° = -n·F·ΔE°
 */
export function evaluateRedoxPair(
  nodeA: CanvasNode,
  nodeB: CanvasNode
): RedoxPairEvaluation | null {
  const mA = matchHalfSpecies(nodeA);
  const mB = matchHalfSpecies(nodeB);
  if (!mA || !mB) return null;
  if (mA.spec.id === mB.spec.id) return null;

  // 必须一个作为氧化剂(ox，得电子被还原)，另一个作为还原剂(red，失电子被氧化)
  let oxSide: { node: CanvasNode; spec: HalfReactionSpec; idx: 0 | 1 } | null = null;
  let redSide: { node: CanvasNode; spec: HalfReactionSpec; idx: 0 | 1 } | null = null;

  if (mA.role === 'ox' && mB.role === 'red') {
    oxSide = { node: nodeA, spec: mA.spec, idx: 0 };
    redSide = { node: nodeB, spec: mB.spec, idx: 1 };
  } else if (mA.role === 'red' && mB.role === 'ox') {
    oxSide = { node: nodeB, spec: mB.spec, idx: 1 };
    redSide = { node: nodeA, spec: mA.spec, idx: 0 };
  } else if (mA.role === 'ox' && mB.role === 'ox') {
    // 特例：如 Fe2+ 与 Cr2O7^2-/MnO4-，Fe²⁺ 可切换为 Fe²⁺/Fe³⁺ 还原剂半反应
    const fe32 = STANDARD_HALF_REACTIONS.find((s) => s.id === 'fe3_fe2')!;
    if (mA.spec.id === 'fe2_fe' && mB.spec.e0Volt > fe32.e0Volt) {
      redSide = { node: nodeA, spec: fe32, idx: 0 };
      oxSide = { node: nodeB, spec: mB.spec, idx: 1 };
    } else if (mB.spec.id === 'fe2_fe' && mA.spec.e0Volt > fe32.e0Volt) {
      redSide = { node: nodeB, spec: fe32, idx: 1 };
      oxSide = { node: nodeA, spec: mA.spec, idx: 0 };
    } else {
      return null;
    }
  } else {
    return null;
  }

  const cathode = oxSide.spec; // 得电子被还原
  const anode = redSide.spec; // 失电子被氧化
  const deltaE0Volt = Math.round((cathode.e0Volt - anode.e0Volt) * 1000) / 1000;
  const nTransferred = lcm(cathode.electrons, anode.electrons);
  const cMult = Math.round(nTransferred / cathode.electrons);
  const aMult = Math.round(nTransferred / anode.electrons);
  const deltaG0KjMol = Math.round(-nTransferred * 96.485 * deltaE0Volt * 10) / 10;
  const spontaneous = deltaE0Volt > 0.01;

  const cReactCoeff = cMult * cathode.oxCoeffInHalf;
  const aReactCoeff = aMult * anode.redCoeffInHalf;
  const cProdCoeff = cMult * cathode.redCoeffInHalf;
  const aProdCoeff = aMult * anode.oxCoeffInHalf;

  const fmtC = (c: number) => (c > 1 ? `${c} ` : '');
  const balancedEquation = `${fmtC(aReactCoeff)}${anode.redFormula} + ${fmtC(cReactCoeff)}${cathode.oxFormula} ${
    spontaneous ? '⟶' : '⇸'
  } ${fmtC(aProdCoeff)}${anode.oxFormula} + ${fmtC(cProdCoeff)}${cathode.redFormula}`;

  const e0Sign = deltaE0Volt >= 0 ? '+' : '';
  const dgSign = deltaG0KjMol >= 0 ? '+' : '';
  const verdictSummary = spontaneous
    ? `热力学自发（ΔE° = ${e0Sign}${deltaE0Volt.toFixed(2)} V > 0，n = ${nTransferred}e⁻，ΔG° = ${dgSign}${deltaG0KjMol.toFixed(1)} kJ/mol）`
    : `常温标态不自发（ΔE° = ${e0Sign}${deltaE0Volt.toFixed(2)} V ≤ 0，ΔG° = ${dgSign}${deltaG0KjMol.toFixed(1)} kJ/mol）：${anode.redFormula} 还原性不足以还原 ${cathode.oxFormula}`;

  if (!spontaneous) {
    return {
      matched: true,
      spontaneous: false,
      cathode,
      anode,
      deltaE0Volt,
      deltaG0KjMol,
      electronsTransferred: nTransferred,
      balancedEquation,
      cathodeNodeRoleIndex: oxSide.idx,
      anodeNodeRoleIndex: redSide.idx,
      cathodeReactantCoeff: cReactCoeff,
      anodeReactantCoeff: aReactCoeff,
      cathodeProductCoeff: cProdCoeff,
      anodeProductCoeff: aProdCoeff,
      verdictSummary,
      deduction: {
        matched: false,
        title: `电极电势判据：常温不自发（ΔE° = ${e0Sign}${deltaE0Volt.toFixed(2)} V）`,
        summary: `${balancedEquation}。${verdictSummary}（E°(${cathode.oxFormula}/${cathode.redFormula})=${cathode.e0Volt.toFixed(2)} V vs E°(${anode.oxFormula}/${anode.redFormula})=${anode.e0Volt.toFixed(2)} V）。`,
        newNodes: [],
        newEdges: [],
      },
    };
  }

  // 按输入节点顺序整理 reactantRefs 与系数，保证计量条精准匹配
  const reactantRefs =
    redSide.idx === 0
      ? [`existing:${nodeA.id}`, `existing:${nodeB.id}`]
      : [`existing:${nodeB.id}`, `existing:${nodeA.id}`];
  const reactantCoeffs =
    redSide.idx === 0 ? [aReactCoeff, cReactCoeff] : [aReactCoeff, cReactCoeff];

  const deduction: SandboxDeductionResult = {
    matched: true,
    title: `氧化还原自发置换（ΔE° = +${deltaE0Volt.toFixed(2)} V · n = ${nTransferred}e⁻）`,
    summary: `${balancedEquation}。${verdictSummary}。现象：${cathode.phenomenon}。`,
    newNodes: [
      {
        tempKey: 'redox_ox_prod',
        title: anode.oxLabel,
        spinLabel: `氧化产物 · E°=${anode.e0Volt.toFixed(2)}V`,
        notes: `${anode.redFormula} 失去 ${nTransferred}e⁻ 被氧化；${balancedEquation}`,
        graph: anode.buildOxGraph(),
      },
      {
        tempKey: 'redox_red_prod',
        title: cathode.redLabel,
        spinLabel: `还原产物 · E°=${cathode.e0Volt.toFixed(2)}V`,
        notes: `${cathode.oxFormula} 得到 ${nTransferred}e⁻ 被还原；${cathode.phenomenon}`,
        graph: cathode.buildRedGraph(),
      },
    ],
    newEdges: [
      {
        reactantRefs,
        productRefs: ['new:redox_ox_prod', 'new:redox_red_prod'],
        reactantCoeffs,
        reactantEquivs: reactantCoeffs.map((c) => Number((c / reactantCoeffs[0]).toFixed(2))),
        productCoeffs: [aProdCoeff, cProdCoeff],
        reagentsText: `ΔE° = +${deltaE0Volt.toFixed(2)} V · ΔG° = ${deltaG0KjMol.toFixed(1)} kJ/mol`,
        stepLabel: `半反应法配平 (${nTransferred}e⁻)`,
        yieldPercent: deltaE0Volt > 0.4 ? 95 : 85,
        arrowKind: 'forward',
      },
    ],
  };

  return {
    matched: true,
    spontaneous: true,
    cathode,
    anode,
    deltaE0Volt,
    deltaG0KjMol,
    electronsTransferred: nTransferred,
    balancedEquation,
    cathodeNodeRoleIndex: oxSide.idx,
    anodeNodeRoleIndex: redSide.idx,
    cathodeReactantCoeff: cReactCoeff,
    anodeReactantCoeff: aReactCoeff,
    cathodeProductCoeff: cProdCoeff,
    anodeProductCoeff: aProdCoeff,
    verdictSummary,
    deduction,
  };
}
