import { analyzeGraphLocal } from '../kernel/localKernel';
import type { ChemGraph, CurvedArrowOp } from '../kernel/types';

export interface MechanismPreset {
  id: string;
  name: string;
  subtitle: string;
  graph: ChemGraph;
  suggestedArrows: CurvedArrowOp[];
  hint: string;
}

function emptyOverlays() {
  return {
    partial_charges: [],
    charge_source: 'GasteigerL1' as const,
    fukui_nucleophilic: null,
    fukui_electrophilic: null,
    hbd_atoms: [],
    hba_atoms: [],
    diagnostics: [],
  };
}

function atom(id: number, atomic_num: number, x: number, y: number, formal_charge = 0) {
  return {
    id,
    atomic_num,
    formal_charge,
    lone_pairs: 0,
    radical_electrons: 0,
    implicit_h: 0,
    pos_2d: [x, y] as [number, number],
    pos_3d: null,
  };
}

function buildPresetGraph(id: string, atoms: ChemGraph['atoms'], bonds: ChemGraph['bonds']): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms,
    bonds,
    overlays: emptyOverlays(),
  };
  return analyzeGraphLocal(raw, true).graph;
}

export const MECHANISM_PRESETS: MechanismPreset[] = [
  {
    id: 'malonic-decarboxylation',
    name: '丙二酸热脱羧',
    subtitle: '六元环协同 3 弯箭头 → 乙酸烯醇 + CO₂',
    hint: '按“载入示例弯箭头”或手动拖出 3 根闭环弯箭头，按 Enter 一次性原子结算',
    graph: buildPresetGraph(
      'malonic-acid',
      [
        atom(1, 6, 262.65, 262),
        atom(2, 8, 262.65, 190),
        atom(3, 1, 325, 154),
        atom(4, 8, 387.35, 190),
        atom(5, 6, 387.35, 262),
        atom(6, 6, 325, 298),
        atom(7, 8, 200.3, 298),
        atom(8, 8, 449.7, 298),
      ],
      [
        { id: 1, from: 1, to: 2, order: 2, stereo: 'None' },
        { id: 2, from: 4, to: 3, order: 1, stereo: 'None' },
        { id: 3, from: 4, to: 5, order: 1, stereo: 'None' },
        { id: 4, from: 5, to: 6, order: 1, stereo: 'None' },
        { id: 5, from: 6, to: 1, order: 1, stereo: 'None' },
        { id: 6, from: 1, to: 7, order: 1, stereo: 'None' },
        { id: 7, from: 5, to: 8, order: 2, stereo: 'None' },
      ]
    ),
    suggestedArrows: [
      { electrons: 2, source: { Bond: 1 }, target: { NewBond: [2, 3] } },
      { electrons: 2, source: { Bond: 2 }, target: { NewBond: [4, 5] } },
      { electrons: 2, source: { Bond: 4 }, target: { NewBond: [6, 1] } },
    ],
  },
  {
    id: 'ester-hydrolysis',
    name: '酯水解亲核加成',
    subtitle: '乙酸甲酯 + OH⁻ → 四面体中间体',
    hint: '从 OH⁻ 孤对电子拖向羰基碳 C#2，同时将 C=O 双键打开到氧原子 O#3',
    graph: buildPresetGraph(
      'ester-hydrolysis',
      [
        atom(1, 6, 217.65, 276),
        atom(2, 6, 280, 240),
        atom(3, 8, 280, 168),
        atom(4, 8, 342.35, 276),
        atom(5, 6, 404.7, 240),
        atom(6, 8, 280, 312, -1),
      ],
      [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
        { id: 2, from: 2, to: 3, order: 2, stereo: 'None' },
        { id: 3, from: 2, to: 4, order: 1, stereo: 'None' },
        { id: 4, from: 4, to: 5, order: 1, stereo: 'None' },
      ]
    ),
    suggestedArrows: [
      { electrons: 2, source: { LonePair: 6 }, target: { NewBond: [6, 2] } },
      { electrons: 2, source: { Bond: 2 }, target: { Atom: 3 } },
    ],
  },
  {
    id: 'diels-alder',
    name: 'Diels-Alder [4+2]',
    subtitle: '1,3-丁二烯 + 乙烯 → 环己烯',
    hint: '三根协同 π 电子弯箭头同时成两个 σ 键并迁移双键，不触发假性五价碳报错',
    graph: buildPresetGraph(
      'diels-alder',
      [
        atom(1, 6, 295, 178),
        atom(2, 6, 232.65, 214),
        atom(3, 6, 232.65, 286),
        atom(4, 6, 295, 322),
        atom(5, 6, 357.35, 214),
        atom(6, 6, 357.35, 286),
      ],
      [
        { id: 1, from: 1, to: 2, order: 2, stereo: 'None' },
        { id: 2, from: 2, to: 3, order: 1, stereo: 'None' },
        { id: 3, from: 3, to: 4, order: 2, stereo: 'None' },
        { id: 4, from: 5, to: 6, order: 2, stereo: 'None' },
      ]
    ),
    suggestedArrows: [
      { electrons: 2, source: { Bond: 1 }, target: { NewBond: [1, 5] } },
      { electrons: 2, source: { Bond: 4 }, target: { NewBond: [6, 4] } },
      { electrons: 2, source: { Bond: 3 }, target: { NewBond: [2, 3] } },
    ],
  },
  {
    id: 'cl2-homolysis',
    name: 'Cl₂ 光照均裂',
    subtitle: '两根单电子鱼钩箭头 → 2 Cl· 自由基',
    hint: '体验单电子鱼钩箭头（1e）：BE 矩阵按电子数精确结算，零截断误差',
    graph: buildPresetGraph(
      'cl2-homolysis',
      [atom(1, 17, 274, 240), atom(2, 17, 346, 240)],
      [{ id: 1, from: 1, to: 2, order: 1, stereo: 'None' }]
    ),
    suggestedArrows: [
      { electrons: 1, source: { Bond: 1 }, target: { Atom: 1 } },
      { electrons: 1, source: { Bond: 1 }, target: { Atom: 2 } },
    ],
  },
  {
    id: 'au-cn2',
    name: '[Au(CN)₂]⁻ 配合物',
    subtitle: 'd 区过渡金属 18 电子参考模式',
    hint: '过渡金属自动切换配位数与 18 电子参考诊断，绝不阻断配合物绘制',
    graph: buildPresetGraph(
      'au-cn2',
      [
        atom(1, 79, 320, 240, -1),
        atom(2, 6, 248, 240),
        atom(3, 7, 176, 240),
        atom(4, 6, 392, 240),
        atom(5, 7, 464, 240),
      ],
      [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
        { id: 2, from: 2, to: 3, order: 3, stereo: 'None' },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' },
        { id: 4, from: 4, to: 5, order: 3, stereo: 'None' },
      ]
    ),
    suggestedArrows: [],
  },
];
