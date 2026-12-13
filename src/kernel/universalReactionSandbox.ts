import { analyzeGraphLocal, computeSummary } from './localKernel';
import { analyzeReactionEdge } from './reactionKnowledgeBase';
import { checkReagentCompatibility } from './reagentSafety';
import type {
  BondStereo,
  CanvasNode,
  CanvasNodeKind,
  ChemGraph,
  ReactionArrowKind,
} from './types';

export type QuickSubstanceDomain = 'inorganic' | 'coordination' | 'carbene_radical' | 'organic';

export interface PresetAtomSpec {
  id: number;
  z: number;
  x: number;
  y: number;
  formal_charge?: number;
  radical_electrons?: number;
  implicit_h?: number;
  lone_pairs?: number;
}

export interface PresetBondSpec {
  id: number;
  from: number;
  to: number;
  order: number;
  stereo?: BondStereo;
}

export interface QuickSubstancePreset {
  id: string;
  title: string;
  formulaHint: string;
  domain: QuickSubstanceDomain;
  tag: string;
  kind?: CanvasNodeKind;
  spinLabel?: string;
  notes: string;
  /** 若设 explicitH=true，则保留精确的 implicit_h / lone_pairs / radical_electrons（卡宾/自由基/配合物必须为 true） */
  explicitH?: boolean;
  atoms: PresetAtomSpec[];
  bonds: PresetBondSpec[];
}

export function buildPresetGraph(
  id: string,
  atoms: PresetAtomSpec[],
  bonds: PresetBondSpec[],
  explicitH = false
): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      formal_charge: a.formal_charge ?? 0,
      radical_electrons: a.radical_electrons ?? 0,
      isotope: null,
      pos_2d: [a.x, a.y],
      pos_3d: null,
      implicit_h: a.implicit_h ?? 0,
      lone_pairs: a.lone_pairs ?? 0,
    })),
    bonds: bonds.map((b) => ({
      id: b.id,
      from: b.from,
      to: b.to,
      order: b.order,
      stereo: b.stereo ?? 'None',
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

/**
 * 覆盖无机 / 配合物 / 卡宾与自由基 / 经典有机四大板块的快捷物质库
 * 用于「新建物质」与「宇宙沙盒自由拼装推演」
 */
export const QUICK_SUBSTANCE_PRESETS: QuickSubstancePreset[] = [
  // ===== 1. 卡宾与自由基 =====
  {
    id: 'carbene_ccl2',
    title: '单线态二氯卡宾 (:CCl₂)',
    formulaHint: 'CCl₂',
    domain: 'carbene_radical',
    tag: '单线态卡宾',
    spinLabel: '单线态 ↑↓',
    notes: '二价 6 电子碳（sp² 孤对电子 + 空 2p 轨道），与烯烃发生立体专一协同环丙烷化',
    explicitH: true,
    atoms: [
      { id: 1, z: 6, x: 260, y: 170, implicit_h: 0, lone_pairs: 1 },
      { id: 2, z: 17, x: 204, y: 214, implicit_h: 0, lone_pairs: 3 },
      { id: 3, z: 17, x: 316, y: 214, implicit_h: 0, lone_pairs: 3 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 1, to: 3, order: 1 },
    ],
  },
  {
    id: 'carbene_ch2_triplet',
    title: '三线态亚甲基 (:CH₂)',
    formulaHint: 'CH₂',
    domain: 'carbene_radical',
    tag: '三线态卡宾 · Logo',
    spinLabel: '三线态 ↑↑ · 133.7°',
    notes: 'Carbene Logo 本体：键角 133.7°，带两个平行自旋未成对电子，与烯烃经 1,3-双自由基分步环丙烷化（Skell 假说）',
    explicitH: true,
    atoms: [
      // H-C-H 键角精确为 133.7°（半角 66.85°）
      { id: 1, z: 6, x: 260, y: 174, implicit_h: 0, lone_pairs: 0, radical_electrons: 2 },
      { id: 2, z: 1, x: 196, y: 201, implicit_h: 0, lone_pairs: 0 },
      { id: 3, z: 1, x: 324, y: 201, implicit_h: 0, lone_pairs: 0 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 1, to: 3, order: 1 },
    ],
  },
  {
    id: 'radical_br',
    title: '溴自由基 (Br•)',
    formulaHint: 'Br•',
    domain: 'carbene_radical',
    tag: '自由基',
    spinLabel: '单电子 ↑',
    notes: '光/热均裂 Br₂ 产生，对叔碳/苄位 C–H 具有高选择性夺氢能力',
    explicitH: true,
    atoms: [{ id: 1, z: 35, x: 260, y: 190, implicit_h: 0, lone_pairs: 3, radical_electrons: 1 }],
    bonds: [],
  },
  {
    id: 'diazo_ketone',
    title: 'α-重氮丙酮 (Wolff 前体)',
    formulaHint: 'C₃H₄N₂O',
    domain: 'carbene_radical',
    tag: '卡宾前体',
    notes: '受热/光照/Ag₂O 脱 N₂ 生成酮卡宾并发生 Wolff 重排成烯酮',
    explicitH: true,
    atoms: [
      { id: 1, z: 6, x: 140, y: 205, implicit_h: 3 },
      { id: 2, z: 6, x: 202, y: 170, implicit_h: 0 },
      { id: 3, z: 8, x: 202, y: 102, implicit_h: 0, lone_pairs: 2 },
      { id: 4, z: 6, x: 264, y: 205, implicit_h: 1, formal_charge: -1, lone_pairs: 1 },
      { id: 5, z: 7, x: 326, y: 170, implicit_h: 0, formal_charge: 1 },
      { id: 6, z: 7, x: 388, y: 135, implicit_h: 0, lone_pairs: 1 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 2 },
      { id: 3, from: 2, to: 4, order: 1 },
      { id: 4, from: 4, to: 5, order: 1 },
      { id: 5, from: 5, to: 6, order: 3 },
    ],
  },

  // ===== 2. 无机常见物质（酸、碱、盐、路易斯酸、单质） =====
  {
    id: 'inorg_oh',
    title: '氢氧根 / NaOH (HO⁻)',
    formulaHint: 'HO⁻',
    domain: 'inorganic',
    tag: '强碱',
    notes: '强碱 / 亲核试剂，可引发氯仿 α-消除、酸碱中和与 Sₙ2 水解',
    explicitH: true,
    atoms: [{ id: 1, z: 8, x: 260, y: 190, formal_charge: -1, implicit_h: 1, lone_pairs: 3 }],
    bonds: [],
  },
  {
    id: 'inorg_hcl',
    title: '氯化氢 / 盐酸 (HCl)',
    formulaHint: 'HCl',
    domain: 'inorganic',
    tag: '强酸',
    notes: '经典质子强酸，与碱中和、与碳酸氢钠反应放出 CO₂',
    explicitH: true,
    atoms: [
      { id: 1, z: 1, x: 224, y: 190, implicit_h: 0 },
      { id: 2, z: 17, x: 296, y: 190, implicit_h: 0, lone_pairs: 3 },
    ],
    bonds: [{ id: 1, from: 1, to: 2, order: 1 }],
  },
  {
    id: 'inorg_h2o',
    title: '水 (H₂O)',
    formulaHint: 'H₂O',
    domain: 'inorganic',
    tag: '极性溶剂 / 配体',
    notes: '两性分子与经典氧配体，遇 Na / LiAlH₄ 剧烈放氢',
    explicitH: true,
    atoms: [
      { id: 1, z: 8, x: 260, y: 172, implicit_h: 0, lone_pairs: 2 },
      { id: 2, z: 1, x: 204, y: 208, implicit_h: 0 },
      { id: 3, z: 1, x: 316, y: 208, implicit_h: 0 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 1, to: 3, order: 1 },
    ],
  },
  {
    id: 'inorg_bf3',
    title: '三氟化硼 (BF₃)',
    formulaHint: 'BF₃',
    domain: 'inorganic',
    tag: '路易斯酸',
    spinLabel: '平面 sp² · 空 2p',
    notes: '经典缺电子路易斯酸，与 :NH₃ 发生配位加合转为四面体',
    explicitH: true,
    atoms: [
      { id: 1, z: 5, x: 260, y: 190, implicit_h: 0 },
      { id: 2, z: 9, x: 260, y: 120, implicit_h: 0, lone_pairs: 3 },
      { id: 3, z: 9, x: 200, y: 225, implicit_h: 0, lone_pairs: 3 },
      { id: 4, z: 9, x: 320, y: 225, implicit_h: 0, lone_pairs: 3 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 1, to: 3, order: 1 },
      { id: 3, from: 1, to: 4, order: 1 },
    ],
  },
  {
    id: 'inorg_nh3',
    title: '氨气 (:NH₃)',
    formulaHint: 'NH₃',
    domain: 'inorganic',
    tag: '路易斯碱 / 配体',
    notes: '含孤对电子的强配位氮配体与路易斯碱',
    explicitH: true,
    atoms: [{ id: 1, z: 7, x: 260, y: 190, implicit_h: 3, lone_pairs: 1 }],
    bonds: [],
  },
  {
    id: 'inorg_nahco3',
    title: '碳酸氢钠 (NaHCO₃)',
    formulaHint: 'NaHCO₃',
    domain: 'inorganic',
    tag: '无机盐 / 弱碱',
    notes: '遇酸（如 HCl / 羧酸）立即中和并放出 CO₂ 气体',
    explicitH: true,
    atoms: [
      { id: 1, z: 6, x: 256, y: 185, implicit_h: 0 },
      { id: 2, z: 8, x: 256, y: 118, implicit_h: 0, lone_pairs: 2 },
      { id: 3, z: 8, x: 196, y: 220, implicit_h: 1, lone_pairs: 2 },
      { id: 4, z: 8, x: 316, y: 220, formal_charge: -1, implicit_h: 0, lone_pairs: 3 },
      { id: 5, z: 11, x: 374, y: 185, formal_charge: 1, implicit_h: 0 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 2 },
      { id: 2, from: 1, to: 3, order: 1 },
      { id: 3, from: 1, to: 4, order: 1 },
    ],
  },
  {
    id: 'inorg_agno3',
    title: '硝酸银 (AgNO₃)',
    formulaHint: 'AgNO₃',
    domain: 'inorganic',
    tag: '沉淀试剂',
    notes: '与 Cl⁻ (如 NaCl / HCl) 瞬间生成白色 AgCl↓ 沉淀',
    explicitH: true,
    atoms: [
      { id: 1, z: 47, x: 180, y: 190, formal_charge: 1, implicit_h: 0 },
      { id: 2, z: 7, x: 280, y: 190, formal_charge: 1, implicit_h: 0 },
      { id: 3, z: 8, x: 280, y: 126, implicit_h: 0, lone_pairs: 2 },
      { id: 4, z: 8, x: 228, y: 228, formal_charge: -1, implicit_h: 0, lone_pairs: 3 },
      { id: 5, z: 8, x: 332, y: 228, formal_charge: -1, implicit_h: 0, lone_pairs: 3 },
    ],
    bonds: [
      { id: 1, from: 2, to: 3, order: 2 },
      { id: 2, from: 2, to: 4, order: 1 },
      { id: 3, from: 2, to: 5, order: 1 },
    ],
  },
  {
    id: 'inorg_nacl',
    title: '氯化钠 (NaCl)',
    formulaHint: 'NaCl',
    domain: 'inorganic',
    tag: '氯离子源',
    notes: '与 AgNO₃ 复分解生成白色 AgCl 沉淀',
    explicitH: true,
    atoms: [
      { id: 1, z: 11, x: 220, y: 190, formal_charge: 1, implicit_h: 0 },
      { id: 2, z: 17, x: 300, y: 190, formal_charge: -1, implicit_h: 0, lone_pairs: 4 },
    ],
    bonds: [],
  },
  {
    id: 'inorg_na',
    title: '金属钠 (Na)',
    formulaHint: 'Na',
    domain: 'inorganic',
    tag: '活泼金属',
    notes: '遇水剧烈放热并生成 NaOH 与易燃 H₂ 气体',
    explicitH: true,
    atoms: [{ id: 1, z: 11, x: 260, y: 190, implicit_h: 0, radical_electrons: 1 }],
    bonds: [],
  },
  {
    id: 'inorg_br2',
    title: '液溴 (Br₂)',
    formulaHint: 'Br₂',
    domain: 'inorganic',
    tag: '卤素单质',
    notes: '与烯烃反式亲电加成，或在光照下与烷烃发生自由基取代',
    explicitH: true,
    atoms: [
      { id: 1, z: 35, x: 220, y: 190, implicit_h: 0, lone_pairs: 3 },
      { id: 2, z: 35, x: 300, y: 190, implicit_h: 0, lone_pairs: 3 },
    ],
    bonds: [{ id: 1, from: 1, to: 2, order: 1 }],
  },

  // ===== 3. 无机配合物与过渡金属 =====
  {
    id: 'coord_co_cl',
    title: '氯五氨合钴(III) [Co(NH₃)₅Cl]²⁺',
    formulaHint: '[Co(NH₃)₅Cl]²⁺',
    domain: 'coordination',
    tag: '八面体配合物',
    spinLabel: '低自旋 d⁶ 八面体',
    notes: '与 H₂O 发生经典的解离型（D 机理）配体取代，经五配位四方锥中间体 [Co(NH₃)₅]³⁺',
    explicitH: true,
    atoms: [
      { id: 1, z: 27, x: 260, y: 190, formal_charge: 2, implicit_h: 0 },
      { id: 2, z: 7, x: 260, y: 118, implicit_h: 3 },
      { id: 3, z: 7, x: 260, y: 262, implicit_h: 3 },
      { id: 4, z: 7, x: 188, y: 190, implicit_h: 3 },
      { id: 5, z: 7, x: 212, y: 148, implicit_h: 3 },
      { id: 6, z: 7, x: 212, y: 232, implicit_h: 3 },
      { id: 7, z: 17, x: 334, y: 190, implicit_h: 0, lone_pairs: 3 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 1, to: 3, order: 1 },
      { id: 3, from: 1, to: 4, order: 1 },
      { id: 4, from: 1, to: 5, order: 1, stereo: 'Dash' },
      { id: 5, from: 1, to: 6, order: 1, stereo: 'Wedge' },
      { id: 6, from: 1, to: 7, order: 1 },
    ],
  },
  {
    id: 'coord_cisplatin',
    title: '顺铂 cis-[Pt(NH₃)₂Cl₂]',
    formulaHint: 'PtCl₂H₆N₂',
    domain: 'coordination',
    tag: '平面四方 Pt(II)',
    spinLabel: 'd⁸ 平面四方',
    notes: '经典抗癌金属配合物，水中可逐级水解脱 Cl⁻ 结合 DNA 鸟嘌呤 N7',
    explicitH: true,
    atoms: [
      { id: 1, z: 78, x: 260, y: 190, implicit_h: 0 },
      { id: 2, z: 7, x: 204, y: 138, implicit_h: 3 },
      { id: 3, z: 7, x: 204, y: 242, implicit_h: 3 },
      { id: 4, z: 17, x: 316, y: 138, implicit_h: 0, lone_pairs: 3 },
      { id: 5, z: 17, x: 316, y: 242, implicit_h: 0, lone_pairs: 3 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 1, to: 3, order: 1 },
      { id: 3, from: 1, to: 4, order: 1 },
      { id: 4, from: 1, to: 5, order: 1 },
    ],
  },
  {
    id: 'coord_fe2',
    title: '六水合亚铁离子 [Fe(H₂O)₆]²⁺',
    formulaHint: '[Fe(H₂O)₆]²⁺',
    domain: 'coordination',
    tag: '还原剂 Fe(II)',
    spinLabel: '高自旋 d⁶',
    notes: '可与 [Fe(CN)₆]³⁻ 发生外层单电子氧化还原（Marcus 电子转移）',
    explicitH: true,
    atoms: [
      { id: 1, z: 26, x: 260, y: 190, formal_charge: 2, implicit_h: 0 },
      { id: 2, z: 8, x: 260, y: 120, implicit_h: 2 },
      { id: 3, z: 8, x: 260, y: 260, implicit_h: 2 },
      { id: 4, z: 8, x: 190, y: 190, implicit_h: 2 },
      { id: 5, z: 8, x: 330, y: 190, implicit_h: 2 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 1, to: 3, order: 1 },
      { id: 3, from: 1, to: 4, order: 1 },
      { id: 4, from: 1, to: 5, order: 1 },
    ],
  },
  {
    id: 'coord_ferricyanide',
    title: '铁氰化钾阴离子 [Fe(CN)₆]³⁻',
    formulaHint: '[Fe(CN)₆]³⁻',
    domain: 'coordination',
    tag: '氧化剂 Fe(III)',
    spinLabel: '低自旋 d⁵',
    notes: '与 [Fe(H₂O)₆]²⁺ 发生经典单电子外层氧化还原',
    explicitH: true,
    atoms: [
      { id: 1, z: 26, x: 260, y: 190, formal_charge: -3, implicit_h: 0 },
      { id: 2, z: 6, x: 260, y: 126, implicit_h: 0 },
      { id: 3, z: 7, x: 260, y: 74, implicit_h: 0, lone_pairs: 1 },
      { id: 4, z: 6, x: 324, y: 190, implicit_h: 0 },
      { id: 5, z: 7, x: 376, y: 190, implicit_h: 0, lone_pairs: 1 },
      { id: 6, z: 6, x: 196, y: 190, implicit_h: 0 },
      { id: 7, z: 7, x: 144, y: 190, implicit_h: 0, lone_pairs: 1 },
      { id: 8, z: 6, x: 260, y: 254, implicit_h: 0 },
      { id: 9, z: 7, x: 260, y: 306, implicit_h: 0, lone_pairs: 1 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 3 },
      { id: 3, from: 1, to: 4, order: 1 },
      { id: 4, from: 4, to: 5, order: 3 },
      { id: 5, from: 1, to: 6, order: 1 },
      { id: 6, from: 6, to: 7, order: 3 },
      { id: 7, from: 1, to: 8, order: 1 },
      { id: 8, from: 8, to: 9, order: 3 },
    ],
  },

  // ===== 4. 经典有机反应底物 =====
  {
    id: 'org_chcl3',
    title: '氯仿 (CHCl₃)',
    formulaHint: 'CHCl₃',
    domain: 'organic',
    tag: '卡宾前体',
    notes: '与强碱 HO⁻ 发生 α-消除生成单线态二氯卡宾 :CCl₂',
    atoms: [
      { id: 1, z: 6, x: 260, y: 190 },
      { id: 2, z: 17, x: 260, y: 122 },
      { id: 3, z: 17, x: 202, y: 224 },
      { id: 4, z: 17, x: 318, y: 224 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 1, to: 3, order: 1 },
      { id: 3, from: 1, to: 4, order: 1 },
    ],
  },
  {
    id: 'org_cis_2_butene',
    title: '顺-2-丁烯 (Z)-2-Butene',
    formulaHint: 'C₄H₈',
    domain: 'organic',
    tag: '立体探针烯烃',
    notes: '经典 Skell 立体化学探针：与单线态卡宾立体保持，与三线态卡宾混杂',
    atoms: [
      { id: 1, z: 6, x: 164, y: 214 },
      { id: 2, z: 6, x: 224, y: 166 },
      { id: 3, z: 6, x: 296, y: 166 },
      { id: 4, z: 6, x: 356, y: 214 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 2 },
      { id: 3, from: 3, to: 4, order: 1 },
    ],
  },
  {
    id: 'org_bromobutane',
    title: '1-溴丁烷',
    formulaHint: 'C₄H₉Br',
    domain: 'organic',
    tag: '伯卤代烃',
    notes: '与 HO⁻ 走 Sₙ2 取代，与 t-BuOK 走 E2 消除',
    atoms: [
      { id: 1, z: 6, x: 120, y: 205 },
      { id: 2, z: 6, x: 182, y: 169 },
      { id: 3, z: 6, x: 244, y: 205 },
      { id: 4, z: 6, x: 306, y: 169 },
      { id: 5, z: 35, x: 368, y: 205 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 1 },
      { id: 3, from: 3, to: 4, order: 1 },
      { id: 4, from: 4, to: 5, order: 1 },
    ],
  },
  {
    id: 'org_phenol',
    title: '苯酚',
    formulaHint: 'C₆H₆O',
    domain: 'organic',
    tag: '富电子芳环',
    notes: '碱中与 :CCl₂ 发生 Reimer–Tiemann 邻位甲酰化生成水杨醛',
    atoms: [
      { id: 1, z: 6, x: 260, y: 132 },
      { id: 2, z: 6, x: 318, y: 165 },
      { id: 3, z: 6, x: 318, y: 232 },
      { id: 4, z: 6, x: 260, y: 265 },
      { id: 5, z: 6, x: 202, y: 232 },
      { id: 6, z: 6, x: 202, y: 165 },
      { id: 7, z: 8, x: 260, y: 66 },
    ],
    bonds: [
      { id: 1, from: 1, to: 2, order: 2 },
      { id: 2, from: 2, to: 3, order: 1 },
      { id: 3, from: 3, to: 4, order: 2 },
      { id: 4, from: 4, to: 5, order: 1 },
      { id: 5, from: 5, to: 6, order: 2 },
      { id: 6, from: 6, to: 1, order: 1 },
      { id: 7, from: 1, to: 7, order: 1 },
    ],
  },
];

export interface SandboxNodeBlueprint {
  tempKey: string;
  title: string;
  kind?: CanvasNodeKind;
  spinLabel?: string;
  notes: string;
  graph: ChemGraph;
}

export interface SandboxEdgeBlueprint {
  /** 'existing:<nodeId>' 或 'new:<tempKey>' */
  reactantRefs: string[];
  productRefs: string[];
  reagentsText: string;
  stepLabel: string;
  yieldPercent: number;
  arrowKind?: ReactionArrowKind;
  atlasId?: string;
}

export interface SandboxDeductionResult {
  matched: boolean;
  title: string;
  summary: string;
  atlasId?: string;
  safetyWarning?: string;
  newNodes: SandboxNodeBlueprint[];
  newEdges: SandboxEdgeBlueprint[];
}

function nodeSig(n: CanvasNode): string {
  const s = computeSummary(n.graph);
  return `${n.title} ${s.formula} ${n.spin_label || ''}`.toLowerCase();
}

function hasAny(sig: string, kws: string[]): boolean {
  return kws.some((k) => sig.includes(k));
}

/**
 * 宇宙沙盒式多物质自动反应推演引擎：
 * 用户在画布上随意拼装任意 2 种及以上物质（无机、配合物、卡宾/自由基、有机），
 * 自动识别反应类型、校验安全冲突、生成显式中间体 [⋯] 与全部产物节点（含副产物），
 * 并关联教材级 2D 分步弯箭头/鱼钩图谱与 3D 动画！
 */
export function deduceUniverseSandboxReaction(selectedNodes: CanvasNode[]): SandboxDeductionResult {
  if (selectedNodes.length < 2) {
    return {
      matched: false,
      title: '请至少选中 2 种物质',
      summary: '按住 Shift 点击画布上的 2 张及以上物质卡片，即可自动推演它们混合后的反应过程与机理。',
      newNodes: [],
      newEdges: [],
    };
  }

  const combinedText = selectedNodes.map((n) => n.title).join(' + ');
  const conflicts = checkReagentCompatibility(combinedText);
  const sigs = selectedNodes.map((n) => ({ node: n, sig: nodeSig(n) }));

  const findBy = (kws: string[]) => sigs.find((x) => hasAny(x.sig, kws))?.node ?? null;

  // 1. 氯仿 + 强碱 HO- -> [Cl3C-] -> :CCl2 + Cl- + H2O
  const chcl3 = findBy(['chcl3', '氯仿', 'chloroform']);
  const oh = findBy(['ho⁻', 'naoh', 'koh', '氢氧根', '氢氧化钠', 'oh-']);
  if (chcl3 && oh) {
    const interGraph = buildPresetGraph(
      'sb-cl3c',
      [
        { id: 1, z: 6, x: 260, y: 190, formal_charge: -1, implicit_h: 0, lone_pairs: 1 },
        { id: 2, z: 17, x: 260, y: 122, implicit_h: 0, lone_pairs: 3 },
        { id: 3, z: 17, x: 202, y: 224, implicit_h: 0, lone_pairs: 3 },
        { id: 4, z: 17, x: 318, y: 224, implicit_h: 0, lone_pairs: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
      ],
      true
    );
    const ccl2Preset = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'carbene_ccl2')!;
    const h2oPreset = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_h2o')!;
    return {
      matched: true,
      title: '氯仿 α-消除生成单线态二氯卡宾 (:CCl₂)',
      summary: 'CHCl₃ + HO⁻ 先经质子转移生成 [Cl₃C⁻] 碳负离子中间体，随后发生 α-消除离去 Cl⁻ 得到单线态二氯卡宾 :CCl₂。',
      atlasId: 'carbene_ccl2_generation',
      newNodes: [
        {
          tempKey: 'inter_cl3c',
          title: '[三氯甲基负离子 Cl₃C⁻]',
          kind: 'intermediate',
          spinLabel: '碳负离子中间体',
          notes: 'HO⁻ 夺取 CHCl₃ 酸性 α-H 生成的活性中间体',
          graph: interGraph,
        },
        {
          tempKey: 'prod_ccl2',
          title: '单线态二氯卡宾 (:CCl₂)',
          spinLabel: '单线态 ↑↓',
          notes: 'α-消除产物：可继续与烯烃发生协同环丙烷化',
          graph: buildPresetGraph('sb-ccl2', ccl2Preset.atoms, ccl2Preset.bonds, true),
        },
        {
          tempKey: 'prod_h2o',
          title: '水 (H₂O) + Cl⁻',
          notes: 'α-消除伴生副产物',
          graph: buildPresetGraph('sb-h2o', h2oPreset.atoms, h2oPreset.bonds, true),
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${chcl3.id}`, `existing:${oh.id}`],
          productRefs: ['new:inter_cl3c'],
          reagentsText: '质子转移 (H₂O 离去)',
          stepLabel: '质子转移',
          yieldPercent: 95,
          arrowKind: 'equilibrium',
          atlasId: 'carbene_ccl2_generation',
        },
        {
          reactantRefs: ['new:inter_cl3c'],
          productRefs: ['new:prod_ccl2', 'new:prod_h2o'],
          reagentsText: 'α-消除 (−Cl⁻)',
          stepLabel: 'α-消除生成卡宾',
          yieldPercent: 90,
          arrowKind: 'forward',
          atlasId: 'carbene_ccl2_generation',
        },
      ],
    };
  }

  // 2. 单线态 :CCl2 + 烯烃 -> 顺式协同环丙烷化
  const ccl2 = findBy(['ccl2', '二氯卡宾']);
  const alkene = findBy(['丁烯', 'butene', '烯', 'c4h8', 'c6h10']);
  if (ccl2 && alkene) {
    const prod = buildPresetGraph(
      'sb-cis-ccl2-cyc',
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
    );
    return {
      matched: true,
      title: '单线态 :CCl₂ 协同环丙烷化（顺式立体保持）',
      summary: '烯烃 π 键向卡宾空 2p 轨道给电子、卡宾孤对反馈给 π*，一步协同生成顺式二氯环丙烷。',
      atlasId: 'carbene_singlet_cyclopropanation',
      newNodes: [
        {
          tempKey: 'prod_cis_ccl2',
          title: '顺-1,1-二氯-2,3-二甲基环丙烷',
          spinLabel: '100% 顺式保持',
          notes: '单线态卡宾协同环加成产物，原始烯烃顺式构型完全锁定',
          graph: prod,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${ccl2.id}`, `existing:${alkene.id}`],
          productRefs: ['new:prod_cis_ccl2'],
          reagentsText: '2e 协同环加成',
          stepLabel: '单线态协同环丙烷化',
          yieldPercent: 92,
          arrowKind: 'forward',
          atlasId: 'carbene_singlet_cyclopropanation',
        },
      ],
    };
  }

  // 3. 三线态 :CH2 + 烯烃 -> [1,3-双自由基] -> 顺式 + 反式环丙烷（Skell 假说）
  const ch2 = findBy(['三线态', '亚甲基', 'ch2', 'triplet']);
  if (ch2 && alkene) {
    const dirad = buildPresetGraph(
      'sb-dirad',
      [
        { id: 1, z: 6, x: 224, y: 122, implicit_h: 2, radical_electrons: 1 },
        { id: 2, z: 6, x: 224, y: 194, implicit_h: 1 },
        { id: 3, z: 6, x: 296, y: 194, implicit_h: 1, radical_electrons: 1 },
        { id: 4, z: 6, x: 160, y: 224, implicit_h: 3 },
        { id: 5, z: 6, x: 360, y: 166, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 2, to: 4, order: 1, stereo: 'Wedge' },
        { id: 4, from: 3, to: 5, order: 1, stereo: 'Dash' },
      ],
      true
    );
    const cisProd = buildPresetGraph(
      'sb-cis-cyc',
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
    );
    const transProd = buildPresetGraph(
      'sb-trans-cyc',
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
    );
    return {
      matched: true,
      title: '三线态 :CH₂ 自由基分步环丙烷化（Skell 假说）',
      summary: '三线态卡宾经 1e 单电子鱼钩先形成 [1,3-双自由基] 中间体，C–C 单键自由旋转并自旋翻转（ISC）后关环，生成顺式 + 反式混合物。',
      atlasId: 'carbene_triplet_skell',
      newNodes: [
        {
          tempKey: 'inter_dirad',
          title: '[1,3-双自由基中间体]',
          kind: 'intermediate',
          spinLabel: '双自由基 ↑↑',
          notes: 'C2–C3 单键自由旋转速度大于自旋翻转速率，导致立体构型混杂',
          graph: dirad,
        },
        {
          tempKey: 'prod_cis',
          title: '顺-1,2-二甲基环丙烷',
          spinLabel: '顺式异构体',
          notes: 'Skell 自由基路线产物之一',
          graph: cisProd,
        },
        {
          tempKey: 'prod_trans',
          title: '反-1,2-二甲基环丙烷',
          spinLabel: '反式异构体（键旋转产物）',
          notes: '证明三线态卡宾经过分步双自由基中间体！',
          graph: transProd,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${ch2.id}`, `existing:${alkene.id}`],
          productRefs: ['new:inter_dirad'],
          reagentsText: '1e 鱼钩自由基加合',
          stepLabel: '生成 1,3-双自由基',
          yieldPercent: 95,
          arrowKind: 'forward',
          atlasId: 'carbene_triplet_skell',
        },
        {
          reactantRefs: ['new:inter_dirad'],
          productRefs: ['new:prod_cis', 'new:prod_trans'],
          reagentsText: '键旋转 + 自旋翻转 (ISC)',
          stepLabel: '非立体专一关环',
          yieldPercent: 85,
          arrowKind: 'forward',
          atlasId: 'carbene_triplet_skell',
        },
      ],
    };
  }

  // 4. 无机：BF3 + NH3 -> F3B-NH3 路易斯酸碱加合物
  const bf3 = findBy(['bf3', '三氟化硼']);
  const nh3 = findBy(['nh3', '氨']);
  if (bf3 && nh3) {
    const adduct = buildPresetGraph(
      'sb-bf3-nh3',
      [
        { id: 1, z: 5, x: 224, y: 190, formal_charge: -1, implicit_h: 0 },
        { id: 2, z: 9, x: 170, y: 138, implicit_h: 0, lone_pairs: 3 },
        { id: 3, z: 9, x: 170, y: 242, implicit_h: 0, lone_pairs: 3 },
        { id: 4, z: 9, x: 214, y: 122, implicit_h: 0, lone_pairs: 3 },
        { id: 5, z: 7, x: 304, y: 190, formal_charge: 1, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'Wedge' },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'Dash' },
        { id: 3, from: 1, to: 4, order: 1 },
        { id: 4, from: 1, to: 5, order: 1 },
      ],
      true
    );
    return {
      matched: true,
      title: '无机路易斯酸碱配位加合（BF₃ + :NH₃）',
      summary: ':NH₃ 孤对电子直接注入 BF₃ 的空 2p 轨道形成 B←N 配位键，硼原子杂化由 sp² 平面三角转为 sp³ 四面体。',
      atlasId: 'inorg_lewis_bf3_nh3',
      newNodes: [
        {
          tempKey: 'prod_adduct',
          title: '三氟化硼合氨 (F₃B⁻–N⁺H₃)',
          spinLabel: 'sp³ 四面体配合物',
          notes: '典型无机路易斯酸碱配位加合物',
          graph: adduct,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${bf3.id}`, `existing:${nh3.id}`],
          productRefs: ['new:prod_adduct'],
          reagentsText: '配位给电子 (2e)',
          stepLabel: '路易斯酸碱加合',
          yieldPercent: 98,
          arrowKind: 'forward',
          atlasId: 'inorg_lewis_bf3_nh3',
        },
      ],
    };
  }

  // 5. 无机配合物：[Co(NH3)5Cl]2+ + H2O -> [Co(NH3)5]3+ -> [Co(NH3)5(H2O)]3+ + Cl-
  const coCl = findBy(['co(nh3)5cl', '氯五氨合钴']);
  const h2o = findBy(['h2o', '水']);
  if (coCl && h2o) {
    const inter5 = buildPresetGraph(
      'sb-co5',
      [
        { id: 1, z: 27, x: 260, y: 190, formal_charge: 3, implicit_h: 0 },
        { id: 2, z: 7, x: 260, y: 120, implicit_h: 3 },
        { id: 3, z: 7, x: 260, y: 260, implicit_h: 3 },
        { id: 4, z: 7, x: 190, y: 190, implicit_h: 3 },
        { id: 5, z: 7, x: 214, y: 148, implicit_h: 3 },
        { id: 6, z: 7, x: 214, y: 232, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
        { id: 4, from: 1, to: 5, order: 1, stereo: 'Dash' },
        { id: 5, from: 1, to: 6, order: 1, stereo: 'Wedge' },
      ],
      true
    );
    const prodCoW = buildPresetGraph(
      'sb-co-h2o',
      [
        { id: 1, z: 27, x: 260, y: 190, formal_charge: 3, implicit_h: 0 },
        { id: 2, z: 7, x: 260, y: 120, implicit_h: 3 },
        { id: 3, z: 7, x: 260, y: 260, implicit_h: 3 },
        { id: 4, z: 7, x: 190, y: 190, implicit_h: 3 },
        { id: 5, z: 7, x: 214, y: 148, implicit_h: 3 },
        { id: 6, z: 7, x: 214, y: 232, implicit_h: 3 },
        { id: 7, z: 8, x: 334, y: 190, implicit_h: 2 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
        { id: 4, from: 1, to: 5, order: 1, stereo: 'Dash' },
        { id: 5, from: 1, to: 6, order: 1, stereo: 'Wedge' },
        { id: 6, from: 1, to: 7, order: 1 },
      ],
      true
    );
    const clIon = buildPresetGraph('sb-cl', [{ id: 1, z: 17, x: 260, y: 190, formal_charge: -1, lone_pairs: 4 }], [], true);
    return {
      matched: true,
      title: '八面体配合物解离取代（D 机理）',
      summary: '[Co(NH₃)₅Cl]²⁺ 先解离脱 Cl⁻ 形成五配位四方锥中间体 [Co(NH₃)₅]³⁺，随后被 H₂O 快速捕获生成水合配离子。',
      atlasId: 'inorg_octahedral_d_sub',
      newNodes: [
        {
          tempKey: 'inter_co5',
          title: '[Co(NH₃)₅]³⁺（五配位中间体）',
          kind: 'intermediate',
          spinLabel: '五配位四方锥',
          notes: '决速步 Co–Cl 解离产生的缺配位活性中间体',
          graph: inter5,
        },
        {
          tempKey: 'prod_co_h2o',
          title: '[Co(NH₃)₅(H₂O)]³⁺',
          spinLabel: '八面体水合产物',
          notes: 'H₂O 孤对电子捕获五配位空位形成',
          graph: prodCoW,
        },
        {
          tempKey: 'prod_cl',
          title: '氯离子 (Cl⁻)',
          notes: '离去配体',
          graph: clIon,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${coCl.id}`],
          productRefs: ['new:inter_co5', 'new:prod_cl'],
          reagentsText: '慢步 Co–Cl 异裂解离',
          stepLabel: '解离决速步',
          yieldPercent: 95,
          arrowKind: 'forward',
          atlasId: 'inorg_octahedral_d_sub',
        },
        {
          reactantRefs: ['new:inter_co5', `existing:${h2o.id}`],
          productRefs: ['new:prod_co_h2o'],
          reagentsText: '快步 H₂O 配位捕获',
          stepLabel: '配体结合',
          yieldPercent: 96,
          arrowKind: 'forward',
          atlasId: 'inorg_octahedral_d_sub',
        },
      ],
    };
  }

  // 6. 无机沉淀：AgNO3 + NaCl / HCl -> AgCl↓ + NaNO3
  const agno3 = findBy(['agno3', '硝酸银']);
  const clSource = findBy(['nacl', '氯化钠', 'hcl', '盐酸']);
  if (agno3 && clSource) {
    const agcl = buildPresetGraph(
      'sb-agcl',
      [
        { id: 1, z: 47, x: 222, y: 190, formal_charge: 1 },
        { id: 2, z: 17, x: 298, y: 190, formal_charge: -1, lone_pairs: 4 },
      ],
      [{ id: 1, from: 1, to: 2, order: 1 }],
      true
    );
    return {
      matched: true,
      title: '无机离子沉淀反应（Ag⁺ + Cl⁻ → AgCl↓）',
      summary: '银离子与氯离子快速结合生成极难溶白色氯化银沉淀（Ksp = 1.8 × 10⁻¹⁰）。',
      newNodes: [
        {
          tempKey: 'prod_agcl',
          title: '氯化银沉淀 (AgCl↓)',
          spinLabel: '白色沉淀 · Ksp 1.8×10⁻¹⁰',
          notes: 'Ag⁺ 与 Cl⁻ 快速离子结合析出白色沉淀',
          graph: agcl,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${agno3.id}`, `existing:${clSource.id}`],
          productRefs: ['new:prod_agcl'],
          reagentsText: '水溶液室温',
          stepLabel: '离子沉淀',
          yieldPercent: 99,
          arrowKind: 'forward',
        },
      ],
    };
  }

  // 7. 无机产气：HCl + NaHCO3 -> NaCl + H2O + CO2↑
  const hcl = findBy(['hcl', '氯化氢', '盐酸']);
  const nahco3 = findBy(['nahco3', '碳酸氢钠']);
  if (hcl && nahco3) {
    const co2 = buildPresetGraph(
      'sb-co2',
      [
        { id: 1, z: 8, x: 188, y: 190, lone_pairs: 2 },
        { id: 2, z: 6, x: 260, y: 190 },
        { id: 3, z: 8, x: 332, y: 190, lone_pairs: 2 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 2 },
      ],
      true
    );
    const h2oP = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_h2o')!;
    return {
      matched: true,
      title: '酸与碳酸氢盐放气反应（HCl + NaHCO₃ → CO₂↑ + H₂O）',
      summary: 'H⁺ 质子化 HCO₃⁻ 生成不稳定碳酸 [H₂CO₃]，迅速分解放出线性 CO₂ 气体与水。',
      newNodes: [
        {
          tempKey: 'prod_co2',
          title: '二氧化碳 (CO₂↑)',
          spinLabel: 'sp 线性气体 180°',
          notes: 'H₂CO₃ 迅速分解逸出大量气泡',
          graph: co2,
        },
        {
          tempKey: 'prod_h2o',
          title: '水 (H₂O) + NaCl',
          notes: '中和副产物',
          graph: buildPresetGraph('sb-h2o-2', h2oP.atoms, h2oP.bonds, true),
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${hcl.id}`, `existing:${nahco3.id}`],
          productRefs: ['new:prod_co2', 'new:prod_h2o'],
          reagentsText: '质子化 → [H₂CO₃] 分解',
          stepLabel: '酸碱中和产气',
          yieldPercent: 98,
          arrowKind: 'forward',
        },
      ],
    };
  }

  // 8. 无机中和：HCl + HO- -> H2O + Cl-
  if (hcl && oh) {
    const h2oP = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_h2o')!;
    const clIon = buildPresetGraph('sb-cl-n', [{ id: 1, z: 17, x: 260, y: 190, formal_charge: -1, lone_pairs: 4 }], [], true);
    return {
      matched: true,
      title: '强酸强碱中和反应（HCl + HO⁻ → H₂O + Cl⁻）',
      summary: 'HO⁻ 孤对电子夺取 HCl 的质子，强放热生成水与氯离子。',
      newNodes: [
        { tempKey: 'prod_h2o', title: '水 (H₂O)', notes: '中和产物', graph: buildPresetGraph('sb-h2o-n', h2oP.atoms, h2oP.bonds, true) },
        { tempKey: 'prod_cl', title: '氯离子 (Cl⁻)', notes: '共轭碱', graph: clIon },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${hcl.id}`, `existing:${oh.id}`],
          productRefs: ['new:prod_h2o', 'new:prod_cl'],
          reagentsText: '强放热质子转移',
          stepLabel: '酸碱中和',
          yieldPercent: 99,
          arrowKind: 'forward',
        },
      ],
    };
  }

  // 9. 活泼金属遇水：Na + H2O -> NaOH + 1/2 H2↑（伴安全预警）
  const na = sigs.find((x) => x.sig.includes('金属钠') || computeSummary(x.node.graph).formula === 'Na')?.node ?? null;
  if (na && h2o) {
    const h2 = buildPresetGraph(
      'sb-h2',
      [
        { id: 1, z: 1, x: 224, y: 190 },
        { id: 2, z: 1, x: 296, y: 190 },
      ],
      [{ id: 1, from: 1, to: 2, order: 1 }],
      true
    );
    const ohP = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_oh')!;
    return {
      matched: true,
      title: '金属钠遇水剧烈单电子氧化还原（2 Na + 2 H₂O → 2 NaOH + H₂↑）',
      summary: 'Na 的 3s¹ 单电子迅速还原水分子中的 H⁺，剧烈放热并释放易燃 H₂ 气体！',
      safetyWarning: '高危剧烈放热反应：金属钠遇水可能引燃释放出的氢气并发生飞溅爆炸！',
      atlasId: 'inorg_redox_set',
      newNodes: [
        { tempKey: 'prod_naoh', title: '氢氧化钠 (NaOH)', notes: '强碱性溶液', graph: buildPresetGraph('sb-naoh', ohP.atoms, ohP.bonds, true) },
        { tempKey: 'prod_h2', title: '氢气 (H₂↑)', spinLabel: '易燃气体', notes: '单电子还原产氢', graph: h2 },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${na.id}`, `existing:${h2o.id}`],
          productRefs: ['new:prod_naoh', 'new:prod_h2'],
          reagentsText: '剧烈放热 SET',
          stepLabel: '单电子放氢',
          yieldPercent: 99,
          arrowKind: 'forward',
          atlasId: 'inorg_redox_set',
        },
      ],
    };
  }

  // 10. 无机氧化还原：[Fe(H2O)6]2+ + [Fe(CN)6]3-
  const fe2 = findBy(['fe(h2o)6', '亚铁']);
  const fe3 = findBy(['fe(cn)6', '铁氰']);
  if (fe2 && fe3) {
    const fe3w = buildPresetGraph('sb-fe3w', QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'coord_fe2')!.atoms.map((a, i) => (i === 0 ? { ...a, formal_charge: 3 } : a)), QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'coord_fe2')!.bonds, true);
    const fe2cn = buildPresetGraph('sb-fe2cn', QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'coord_ferricyanide')!.atoms.map((a, i) => (i === 0 ? { ...a, formal_charge: -4 } : a)), QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'coord_ferricyanide')!.bonds, true);
    return {
      matched: true,
      title: '外层单电子氧化还原（Fe²⁺ + [Fe(CN)₆]³⁻）',
      summary: 'Marcus 外层单电子隧穿：Fe(II) 失去 1e 变为 Fe(III)，[Fe(CN)₆]³⁻ 得 1e 变为亚铁氰根 [Fe(CN)₆]⁴⁻。',
      atlasId: 'inorg_redox_set',
      newNodes: [
        { tempKey: 'prod_fe3', title: '[Fe(H₂O)₆]³⁺', spinLabel: 'Fe(III) · d⁵', notes: '被氧化产物', graph: fe3w },
        { tempKey: 'prod_fe2cn', title: '[Fe(CN)₆]⁴⁻', spinLabel: 'Fe(II) · 低自旋 d⁶', notes: '被还原产物', graph: fe2cn },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${fe2.id}`, `existing:${fe3.id}`],
          productRefs: ['new:prod_fe3', 'new:prod_fe2cn'],
          reagentsText: '1e 外层电子转移',
          stepLabel: 'Marcus 单电子氧化还原',
          yieldPercent: 95,
          arrowKind: 'forward',
          atlasId: 'inorg_redox_set',
        },
      ],
    };
  }

  // 11. 通用有机底物 + 试剂自动桥接（调用现有 189+ 反应机理知识库与真实拓扑图变换！）
  const primary = selectedNodes[0];
  const reagentStr = selectedNodes.slice(1).map((n) => n.title).join(' + ');
  const analysis = analyzeReactionEdge(primary.graph, reagentStr, {
    tempK: 298,
    solvent: 'polar_aprotic',
    energyMode: 'thermal',
  });
  const top = analysis.matches[0];
  if (top?.productGraph) {
    return {
      matched: true,
      title: `${top.entry.nameZh}（自动推演）`,
      summary: `${top.reason}（预估分支比 ${top.branchingPercent}%）`,
      safetyWarning: conflicts.length > 0 ? conflicts.map((c) => `${c.title}：${c.detail}`).join('；') : undefined,
      newNodes: [
        {
          tempKey: 'prod_auto',
          title: `${top.entry.nameZh} 产物 (${top.productFormula ?? ''})`.trim(),
          notes: `由「${combinedText}」自动推演生成`,
          graph: top.productGraph,
        },
      ],
      newEdges: [
        {
          reactantRefs: selectedNodes.map((n) => `existing:${n.id}`),
          productRefs: ['new:prod_auto'],
          reagentsText: top.entry.typicalReagents || reagentStr,
          stepLabel: top.entry.nameZh,
          yieldPercent: Math.max(50, Math.min(96, Math.round(top.branchingPercent))),
          arrowKind: 'forward',
        },
      ],
    };
  }

  if (conflicts.length > 0) {
    return {
      matched: false,
      title: '检测到高危同锅试剂冲突',
      summary: conflicts.map((c) => `${c.title}：${c.detail}`).join('；'),
      safetyWarning: conflicts[0].detail,
      newNodes: [],
      newEdges: [],
    };
  }

  return {
    matched: false,
    title: '未找到直接自发反应路径',
    summary: `「${combinedText}」在常温下未匹配到已知自发基元反应；你可以添加催化剂/热光条件、用 2D 弯箭头手动推演，或向右侧 AI 副驾驶提问。`,
    newNodes: [],
    newEdges: [],
  };
}
