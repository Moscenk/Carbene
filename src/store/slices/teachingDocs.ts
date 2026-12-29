/**
 * Focused workspace slice: built-in blank and teaching canvas document builders.
 */
import type { CanvasDocument, CanvasNode, ChemGraph } from '../../kernel/types';
import { analyzeGraphLocal } from '../../kernel/localKernel';
import { recomputeStoichDagLocal } from '../../kernel/dagAndExport';
import { applyAutoLayoutToNodes } from '../../canvas/canvasAutoLayout';
import {
  buildPresetGraph,
  QUICK_SUBSTANCE_PRESETS,
} from '../../kernel/universalReactionSandbox';

export function buildEmptyCanvasDoc(): CanvasDocument {
  return {
    id: 'carbene-workspace',
    title: '未命名化学画布',
    nodes: [],
    edges: [],
  };
}

export function makeTeachingGraph(
  id: string,
  atoms: Array<{ id: number; z: number; x: number; y: number }>,
  bonds: Array<{ id: number; from: number; to: number; order: number }>
): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      formal_charge: 0,
      radical_electrons: 0,
      isotope: null,
      pos_2d: [a.x, a.y],
      pos_3d: null,
      implicit_h: 0,
      lone_pairs: 0,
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
  return analyzeGraphLocal(raw, true).graph;
}

/**
 * Carbene 品牌旗舰教学关卡：单线态二氯卡宾 (:CCl₂) vs 三线态亚甲基 (:CH₂ · Logo 133.7°) 自由基环丙烷化对比
 */
export function buildCarbeneTeachingRouteDoc(): CanvasDocument {
  const byPreset = (id: string) => QUICK_SUBSTANCE_PRESETS.find((p) => p.id === id)!;
  const pChcl3 = byPreset('org_chcl3');
  const pOh = byPreset('inorg_oh');
  const pCcl2 = byPreset('carbene_ccl2');
  const pButene = byPreset('org_cis_2_butene');
  const pCh2 = byPreset('carbene_ch2_triplet');

  const nChcl3: CanvasNode = {
    id: 'carb-chcl3',
    title: '氯仿',
    iupac_en: 'Chloroform',
    x: 0,
    y: 0,
    graph: buildPresetGraph('carb-chcl3', pChcl3.atoms, pChcl3.bonds, false),
    notes: '三个氯的吸电子效应使 α-H 显酸性，可被强碱 HO⁻ 夺取引发 α-消除',
  };
  const nOh: CanvasNode = {
    id: 'carb-oh',
    title: '氢氧根',
    iupac_en: 'Hydroxide ion',
    x: 0,
    y: 0,
    graph: buildPresetGraph('carb-oh', pOh.atoms, pOh.bonds, true),
    notes: '显式共反应物：用孤对电子夺取氯仿 α-H',
  };
  const nCcl2: CanvasNode = {
    id: 'carb-ccl2',
    title: '二氯卡宾',
    iupac_en: 'Dichlorocarbene',
    kind: 'intermediate',
    x: 0,
    y: 0,
    spin_label: '单线态 ↑↓ · 109.2°',
    graph: buildPresetGraph('carb-ccl2', pCcl2.atoms, pCcl2.bonds, true),
    notes: '不稳定活泼中间体（sp² 孤对电子 + 空 2p 轨道），由 CHCl₃ + HO⁻ 经 [Cl₃C⁻] α-消除生成，与烯烃一步协同环丙烷化',
  };
  const nWater: CanvasNode = {
    id: 'carb-h2o',
    title: '水',
    iupac_en: 'Water',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-h2o',
      [
        { id: 1, z: 8, x: 260, y: 158, implicit_h: 0, lone_pairs: 2 },
        { id: 2, z: 1, x: 224, y: 192, implicit_h: 0 },
        { id: 3, z: 1, x: 296, y: 192, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
      ],
      true
    ),
    notes: 'α-消除质子转移副产物（HO⁻ 夺取 CHCl₃ 的 α-H 生成 H₂O）',
  };
  const nCl: CanvasNode = {
    id: 'carb-cl',
    title: '氯离子',
    iupac_en: 'Chloride ion',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-cl',
      [{ id: 1, z: 17, x: 260, y: 172, formal_charge: -1, implicit_h: 0, lone_pairs: 4 }],
      [],
      true
    ),
    notes: 'α-消除离去基团（[Cl₃C⁻] 离去一个 Cl⁻ 生成单线态 :CCl₂）',
  };
  const nButeneA: CanvasNode = {
    id: 'carb-butene-a',
    title: '顺-2-丁烯',
    iupac_en: '(Z)-But-2-ene',
    x: 0,
    y: 0,
    graph: buildPresetGraph('carb-butene-a', pButene.atoms, pButene.bonds, false),
    notes: 'Skell 立体化学探针：检验环丙烷化是否保持顺式构型',
  };
  const nCisCcl2Prod: CanvasNode = {
    id: 'carb-prod-cis-ccl2',
    title: '顺-1,1-二氯-2,3-二甲基环丙烷',
    iupac_en: 'cis-1,1-Dichloro-2,3-dimethylcyclopropane',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-prod-cis-ccl2',
      [
        { id: 1, z: 6, x: 260, y: 138 },
        { id: 2, z: 6, x: 222, y: 204 },
        { id: 3, z: 6, x: 298, y: 204 },
        { id: 4, z: 17, x: 214, y: 86 },
        { id: 5, z: 17, x: 306, y: 86 },
        { id: 6, z: 6, x: 158, y: 232 },
        { id: 7, z: 6, x: 362, y: 232 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 2, to: 3, order: 1 },
        { id: 4, from: 1, to: 4, order: 1 },
        { id: 5, from: 1, to: 5, order: 1 },
        { id: 6, from: 2, to: 6, order: 1, stereo: 'Wedge' },
        { id: 7, from: 3, to: 7, order: 1, stereo: 'Wedge' },
      ]
    ),
    notes: '单线态卡宾一步协同加成，原始 (Z)-顺式构型 100% 保持',
  };

  const nCh2Triplet: CanvasNode = {
    id: 'carb-ch2-triplet',
    title: '亚甲基',
    iupac_en: 'Methylene (triplet)',
    kind: 'intermediate',
    x: 0,
    y: 0,
    spin_label: '三线态 ↑↑ · 133.7°',
    graph: buildPresetGraph('carb-ch2-triplet', pCh2.atoms, pCh2.bonds, true),
    notes: '软件 Logo 本体！高活性三线态双自由基中间体，两个平行自旋未成对电子只能通过 1e 鱼钩分步反应（点击反应箭头可展开 [1,3-双自由基] 中间体）',
  };
  const nButeneB: CanvasNode = {
    id: 'carb-butene-b',
    title: '顺-2-丁烯',
    iupac_en: '(Z)-But-2-ene',
    x: 0,
    y: 0,
    graph: buildPresetGraph('carb-butene-b', pButene.atoms, pButene.bonds, false),
    notes: '与上方单线态路线采用完全相同的顺式烯烃底物对照',
  };
  const nCisProd: CanvasNode = {
    id: 'carb-prod-cis',
    title: '顺-1,2-二甲基环丙烷',
    iupac_en: 'cis-1,2-Dimethylcyclopropane',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-prod-cis',
      [
        { id: 1, z: 6, x: 260, y: 136 },
        { id: 2, z: 6, x: 222, y: 202 },
        { id: 3, z: 6, x: 298, y: 202 },
        { id: 4, z: 6, x: 158, y: 230 },
        { id: 5, z: 6, x: 362, y: 230 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 2, to: 3, order: 1 },
        { id: 4, from: 2, to: 4, order: 1, stereo: 'Wedge' },
        { id: 5, from: 3, to: 5, order: 1, stereo: 'Wedge' },
      ]
    ),
    notes: '三线态自由基关环产物之一（顺式）',
  };
  const nTransProd: CanvasNode = {
    id: 'carb-prod-trans',
    title: '反-1,2-二甲基环丙烷',
    iupac_en: 'trans-1,2-Dimethylcyclopropane',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-prod-trans',
      [
        { id: 1, z: 6, x: 260, y: 136 },
        { id: 2, z: 6, x: 222, y: 202 },
        { id: 3, z: 6, x: 298, y: 202 },
        { id: 4, z: 6, x: 158, y: 230 },
        { id: 5, z: 6, x: 362, y: 230 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 2, to: 3, order: 1 },
        { id: 4, from: 2, to: 4, order: 1, stereo: 'Wedge' },
        { id: 5, from: 3, to: 5, order: 1, stereo: 'Dash' },
      ]
    ),
    notes: '双自由基单键旋转后关环生成反式产物，直接印证 Skell 假说',
  };

  const raw: CanvasDocument = {
    id: 'carbene-signature-route',
    title: 'Carbene 旗舰教学关：单线态 :CCl₂ vs 三线态 :CH₂ 自由基环丙烷化',
    nodes: [
      nChcl3,
      nOh,
      nCcl2,
      nWater,
      nCl,
      nButeneA,
      nCisCcl2Prod,
      nCh2Triplet,
      nButeneB,
      nCisProd,
      nTransProd,
    ],
    edges: [
      {
        id: 'carb-e1',
        reactants: [
          { node_id: 'carb-chcl3', coeff: 1, equiv: 1, mass_g: 11.94, moles_mmol: 0, is_limiting: true },
          { node_id: 'carb-oh', coeff: 1, equiv: 1.2, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        products: [
          { node_id: 'carb-ccl2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          { node_id: 'carb-h2o', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          { node_id: 'carb-cl', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        yield_percent: 90,
        reagents_text: 'α-消除（生成 :CCl₂ + H₂O + Cl⁻）',
        step_label: '生成单线态卡宾',
        arrow_kind: 'forward',
        mechanism_atlas_id: 'carbene_ccl2_generation',
        mechanism_arrows: [],
      },
      {
        id: 'carb-e2',
        reactants: [
          { node_id: 'carb-ccl2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: true },
          { node_id: 'carb-butene-a', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        products: [
          { node_id: 'carb-prod-cis-ccl2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        yield_percent: 92,
        reagents_text: '2e 协同环加成',
        step_label: '单线态立体保持',
        arrow_kind: 'forward',
        mechanism_atlas_id: 'carbene_singlet_cyclopropanation',
        mechanism_arrows: [],
      },
      {
        id: 'carb-e3',
        reactants: [
          { node_id: 'carb-ch2-triplet', coeff: 2, equiv: 1, mass_g: 2.81, moles_mmol: 0, is_limiting: true },
          { node_id: 'carb-butene-b', coeff: 2, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        products: [
          { node_id: 'carb-prod-cis', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          { node_id: 'carb-prod-trans', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        yield_percent: 85,
        reagents_text: '1e 自由基分步 + ISC 关环',
        step_label: '三线态 Skell 立体混杂',
        arrow_kind: 'forward',
        mechanism_atlas_id: 'carbene_triplet_skell',
        mechanism_arrows: [],
      },
    ],
  };

  raw.nodes = applyAutoLayoutToNodes(raw);
  return recomputeStoichDagLocal(raw);
}

/**
 * 经典教学示范合成路线（保留备用）：1-溴丁烷 —(t-BuOK, Δ / E2)→ 1-丁烯 —(mCPBA / 环氧化)→ 1,2-环氧丁烷
 */
export function buildTeachingRouteDoc(): CanvasDocument {
  const bromobutane = makeTeachingGraph(
    'teach-node-1',
    [
      { id: 1, z: 6, x: 100, y: 220 },
      { id: 2, z: 6, x: 162.4, y: 184 },
      { id: 3, z: 6, x: 224.7, y: 220 },
      { id: 4, z: 6, x: 287.1, y: 184 },
      { id: 5, z: 35, x: 349.4, y: 220 },
    ],
    [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 1 },
      { id: 3, from: 3, to: 4, order: 1 },
      { id: 4, from: 4, to: 5, order: 1 },
    ]
  );

  const butene = makeTeachingGraph(
    'teach-node-2',
    [
      { id: 1, z: 6, x: 120, y: 220 },
      { id: 2, z: 6, x: 182.4, y: 184 },
      { id: 3, z: 6, x: 244.7, y: 220 },
      { id: 4, z: 6, x: 307.1, y: 184 },
    ],
    [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 1 },
      { id: 3, from: 3, to: 4, order: 2 },
    ]
  );

  const epoxybutane = makeTeachingGraph(
    'teach-node-3',
    [
      { id: 1, z: 6, x: 120, y: 220 },
      { id: 2, z: 6, x: 182.4, y: 184 },
      { id: 3, z: 6, x: 244.7, y: 220 },
      { id: 4, z: 6, x: 316.7, y: 220 },
      { id: 5, z: 8, x: 280.7, y: 157.6 },
    ],
    [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 1 },
      { id: 3, from: 3, to: 4, order: 1 },
      { id: 4, from: 3, to: 5, order: 1 },
      { id: 5, from: 4, to: 5, order: 1 },
    ]
  );

  const n1: CanvasNode = {
    id: 'teach-node-1',
    title: '1-溴丁烷',
    x: 60,
    y: 110,
    graph: bromobutane,
    notes: '在底部投料栏修改克数观察整条合成路线实时级联重算；点击右侧箭头「机理 ▾」查看 E2 消除细节',
  };
  const n2: CanvasNode = {
    id: 'teach-node-2',
    title: '1-丁烯',
    x: 490,
    y: 110,
    graph: butene,
    notes: '大位阻强碱 t-BuOK 促使 1-溴丁烷经反式共平面 E2 消除高选择性生成端烯；右侧可查看 ¹H NMR 与 3D 构象',
  };
  const n3: CanvasNode = {
    id: 'teach-node-3',
    title: '1,2-环氧丁烷',
    x: 920,
    y: 110,
    graph: epoxybutane,
    notes: 'mCPBA 经蝴蝶式协同过渡态完成环氧化；双击任意卡片即可进入 2D 结构与弯箭头编辑器',
  };

  const raw: CanvasDocument = {
    id: 'carbene-teaching-route',
    title: '教学示范：1-溴丁烷 → 1-丁烯 → 1,2-环氧丁烷',
    nodes: [n1, n2, n3],
    edges: [
      {
        id: 'teach-edge-1',
        reactants: [
          { node_id: 'teach-node-1', coeff: 1, equiv: 1, mass_g: 10.0, moles_mmol: 0, is_limiting: true },
        ],
        products: [
          { node_id: 'teach-node-2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        yield_percent: 85,
        reagents_text: 't-BuOK / Δ',
        mechanism_arrows: [],
      },
      {
        id: 'teach-edge-2',
        reactants: [
          { node_id: 'teach-node-2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: true },
        ],
        products: [
          { node_id: 'teach-node-3', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        yield_percent: 90,
        reagents_text: 'mCPBA / CH₂Cl₂',
        mechanism_arrows: [],
      },
    ],
  };

  return recomputeStoichDagLocal(raw);
}
