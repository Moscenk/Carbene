/**
 * 互动「亲手画弯箭头」机理闯关引擎 & 立体异构/互变异构/共振极限式全景展开引擎
 */

import {
  canonicalTopologyHashWasmSync,
  enumerateResonanceStructuresWasmSync,
  enumerateStereoisomersWasmSync,
  enumerateTautomersWasmSync,
} from './chemCoreWasm';
import type { ChemGraph } from './types';

// ============================================================
// 1. Interactive Curved-Arrow Mechanism Challenges
// ============================================================

export interface ChallengeSite {
  id: string;
  label: string;
  role: 'donor' | 'acceptor' | 'both';
  x: number;
  y: number;
  atomSymbol?: string;
  subLabel?: string;
  hintZh: string;
}

export interface ChallengeBond {
  id: string;
  from: string;
  to: string;
  order: 1 | 2 | 3;
}

export interface UserCurvedArrow {
  fromSiteId: string;
  toSiteId: string;
}

export interface CurvedArrowChallenge {
  id: string;
  level: number;
  titleZh: string;
  categoryZh: string;
  difficulty: '基础' | '进阶' | '高阶';
  promptZh: string;
  hintZh: string;
  equationZh: string;
  productNoteZh: string;
  sites: ChallengeSite[];
  bonds: ChallengeBond[];
  /** Each required rule matches one user arrow; group alternatives handle symmetric atoms/bonds */
  requiredArrows: Array<{
    fromIds: string[];
    toIds: string[];
    explanationZh: string;
  }>;
}

export interface CurvedArrowEvaluation {
  passed: boolean;
  scorePct: number;
  matchedCount: number;
  requiredCount: number;
  feedbackZh: string;
  diagnostics: string[];
}

export const CURVED_ARROW_CHALLENGES: CurvedArrowChallenge[] = [
  {
    id: 'sn2_bromomethane',
    level: 1,
    titleZh: 'SN2 背面亲核取代（HO⁻ + CH₃Br）',
    categoryZh: '极性取代',
    difficulty: '基础',
    promptZh: '用两条弯箭头描述氢氧根从 C–Br 背面进攻溴甲烷并同时使溴离子离去的过程。',
    hintZh: '箭头必须从富电子的孤对电子/键出发，指向缺电子碳原子或离去基团：先 HO⁻ → 碳，再 C–Br 键 → Br。',
    equationZh: 'HO⁻ + CH₃–Br → HO–CH₃ + Br⁻',
    productNoteZh: '一步协同完成（瓦尔登构型翻转），无碳正离子中间体。',
    sites: [
      { id: 'O_nu', label: 'HO⁻', role: 'donor', x: 75, y: 120, atomSymbol: 'HO⁻', subLabel: ': :', hintZh: '亲核试剂孤对电子' },
      { id: 'C_el', label: 'C(δ+)', role: 'acceptor', x: 205, y: 120, atomSymbol: 'CH₃', subLabel: 'δ+', hintZh: '亲电四面体碳中心' },
      { id: 'B_cbr', label: 'C–Br σ键', role: 'donor', x: 265, y: 120, subLabel: 'σ', hintZh: 'C–Br 成键电子对' },
      { id: 'Br_lg', label: 'Br', role: 'acceptor', x: 330, y: 120, atomSymbol: 'Br', subLabel: 'δ-', hintZh: '离去基团溴原子' },
    ],
    bonds: [{ id: 'b1', from: 'C_el', to: 'Br_lg', order: 1 }],
    requiredArrows: [
      { fromIds: ['O_nu'], toIds: ['C_el'], explanationZh: 'HO⁻ 孤对电子从背面进攻碳原子形成 C–O 键' },
      { fromIds: ['B_cbr'], toIds: ['Br_lg'], explanationZh: 'C–Br 成键电子对整体转移到 Br 上生成 Br⁻' },
    ],
  },
  {
    id: 'carbene_cyclopropanation',
    level: 2,
    titleZh: '单线态卡宾协同环丙烷化（:CCl₂ + 乙烯）',
    categoryZh: '卡宾特征反应',
    difficulty: '进阶',
    promptZh: '单线态二氯卡宾既有满 sp² 孤对电子又有空 p 轨道。请画出一条 π→空p 和一条孤对电子回馈成环的两条协同弯箭头。',
    hintZh: '一条箭头从乙烯 C=C π 键指向卡宾碳 C(:) ；另一条从卡宾孤对电子 C(:) 指向乙烯双键的另一端碳原子。',
    equationZh: 'CH₂=CH₂ + :CCl₂ → 1,1-二氯环丙烷',
    productNoteZh: '蝴蝶式侧向逼近一步协同环合，完全保持烯烃顺反立体构型。',
    sites: [
      { id: 'C1', label: 'CH₂(左)', role: 'acceptor', x: 115, y: 165, atomSymbol: 'H₂C', hintZh: '烯烃端碳 1' },
      { id: 'PI', label: 'C=C π键', role: 'donor', x: 195, y: 165, subLabel: 'π', hintZh: '富电子烯烃 π 键' },
      { id: 'C2', label: 'CH₂(右)', role: 'acceptor', x: 275, y: 165, atomSymbol: 'CH₂', hintZh: '烯烃端碳 2' },
      { id: 'CARB', label: ':CCl₂', role: 'both', x: 195, y: 72, atomSymbol: ':CCl₂', subLabel: '空p+LP', hintZh: '单线态卡宾碳中心' },
    ],
    bonds: [{ id: 'b_cc', from: 'C1', to: 'C2', order: 2 }],
    requiredArrows: [
      { fromIds: ['PI'], toIds: ['CARB'], explanationZh: '乙烯 π 电子向卡宾空 p 轨道亲电配位' },
      { fromIds: ['CARB'], toIds: ['C1', 'C2'], explanationZh: '卡宾孤对电子顺势回馈给烯烃另一端碳，协同闭环成三元环' },
    ],
  },
  {
    id: 'e2_elimination',
    level: 3,
    titleZh: 'E2 反式共平面协同消除（EtO⁻ + 溴乙烷）',
    categoryZh: '消除反应',
    difficulty: '进阶',
    promptZh: '用三条协同弯箭头表示乙氧基负离子夺取 β-H、形成 C=C 双键并排出 Br⁻ 的 E2 消除。',
    hintZh: '三条链式转移：EtO⁻ → β-H；C–H σ 键 → C–C 键区形成 π 键；C–Br σ 键 → Br。',
    equationZh: 'EtO⁻ + H–CH₂–CH₂–Br → CH₂=CH₂ + EtOH + Br⁻',
    productNoteZh: '需满足反式共平面 (anti-periplanar, 180°) 构象要求。',
    sites: [
      { id: 'BASE', label: 'EtO⁻', role: 'donor', x: 65, y: 70, atomSymbol: 'EtO⁻', hintZh: '强碱乙氧基负离子' },
      { id: 'HB', label: 'β-H', role: 'acceptor', x: 135, y: 70, atomSymbol: 'H', hintZh: '待脱除的 β 质子' },
      { id: 'B_ch', label: 'C–H σ键', role: 'donor', x: 135, y: 112, subLabel: 'σ', hintZh: 'C–H 成键电子对' },
      { id: 'C_b', label: 'Cβ', role: 'both', x: 135, y: 155, atomSymbol: 'CH₂', hintZh: 'β 碳原子' },
      { id: 'B_cc', label: 'C–C 中心', role: 'acceptor', x: 205, y: 155, subLabel: '→C=C', hintZh: '将形成 π 键的 C–C 区域' },
      { id: 'C_a', label: 'Cα', role: 'acceptor', x: 275, y: 155, atomSymbol: 'CH₂', hintZh: 'α 碳原子' },
      { id: 'B_cbr', label: 'C–Br σ键', role: 'donor', x: 320, y: 155, subLabel: 'σ', hintZh: 'C–Br 成键电子对' },
      { id: 'Br_lg', label: 'Br', role: 'acceptor', x: 370, y: 155, atomSymbol: 'Br', hintZh: '离去基团' },
    ],
    bonds: [
      { id: 'b_ch', from: 'HB', to: 'C_b', order: 1 },
      { id: 'b_cc', from: 'C_b', to: 'C_a', order: 1 },
      { id: 'b_cbr', from: 'C_a', to: 'Br_lg', order: 1 },
    ],
    requiredArrows: [
      { fromIds: ['BASE'], toIds: ['HB'], explanationZh: '碱 EtO⁻ 抓取 β-H 质子' },
      { fromIds: ['B_ch'], toIds: ['B_cc', 'C_b', 'C_a'], explanationZh: 'C–H 电子对折向碳–碳间形成 C=C π 键' },
      { fromIds: ['B_cbr'], toIds: ['Br_lg'], explanationZh: 'C–Br 键异裂，Br⁻ 携带孤对电子离去' },
    ],
  },
  {
    id: 'carbonyl_addition',
    level: 4,
    titleZh: '羰基亲核加成（CN⁻ 进攻甲醛）',
    categoryZh: '羰基反应',
    difficulty: '基础',
    promptZh: '沿着 Bürgi–Dunitz 107° 轨道角进攻甲醛羰基碳，并将 C=O π 电子推向氧原子生成醇氧负离子。',
    hintZh: '第一条：CN⁻ → 羰基碳 C；第二条：C=O π 键 → 氧原子 O。',
    equationZh: 'NC⁻ + H₂C=O → NC–CH₂–O⁻',
    productNoteZh: '碳杂化由 sp² 变为四面体 sp³，酸化后得到羟腈产物。',
    sites: [
      { id: 'CN', label: '⁻CN', role: 'donor', x: 85, y: 165, atomSymbol: '⁻CN', hintZh: '碳亲核中心' },
      { id: 'C_co', label: 'C=O 碳', role: 'acceptor', x: 205, y: 135, atomSymbol: 'CH₂', subLabel: 'δ+', hintZh: '缺电子羰基碳' },
      { id: 'PI_co', label: 'C=O π键', role: 'donor', x: 255, y: 105, subLabel: 'π', hintZh: '极化的 C=O 双键' },
      { id: 'O_co', label: 'O', role: 'acceptor', x: 305, y: 75, atomSymbol: 'O', subLabel: 'δ-', hintZh: '高电负性羰基氧' },
    ],
    bonds: [{ id: 'b_co', from: 'C_co', to: 'O_co', order: 2 }],
    requiredArrows: [
      { fromIds: ['CN'], toIds: ['C_co'], explanationZh: 'CN⁻ 沿着 ~107° 进攻羰基碳形成 C–C 键' },
      { fromIds: ['PI_co'], toIds: ['O_co'], explanationZh: 'C=O π 电子对转移至氧原子形成 O⁻' },
    ],
  },
  {
    id: 'acyl_chloride_attack',
    level: 5,
    titleZh: '酰氯醇解四面体加成第一步（MeOH + 乙酰氯）',
    categoryZh: '羧酸衍生物',
    difficulty: '进阶',
    promptZh: '描绘甲醇羟基氧对乙酰氯羰基碳的亲核进攻及 π 键上翻，形成四面体中性加合前体。',
    hintZh: '切记不要直接一步把 Cl 踢走！羧酸衍生物需先经过四面体中间体：MeOH → 羰基碳，C=O π → O。',
    equationZh: 'MeOH + CH₃C(=O)Cl → 四面体中间体 → CH₃COOMe + HCl',
    productNoteZh: '四面体中间体随后才会发生孤对电子下翻踢出 Cl⁻ 的消除步（加成–消除机理）。',
    sites: [
      { id: 'MEOH', label: 'MeOH', role: 'donor', x: 75, y: 155, atomSymbol: 'MeOH', hintZh: '中性亲核试剂醇氧孤对电子' },
      { id: 'C_ac', label: 'C=O 碳', role: 'acceptor', x: 200, y: 135, atomSymbol: 'C(Me)Cl', subLabel: 'δ+', hintZh: '极高亲电性酰氯羰基碳' },
      { id: 'PI_ac', label: 'C=O π键', role: 'donor', x: 200, y: 95, subLabel: 'π', hintZh: '羰基 π 键' },
      { id: 'O_ac', label: 'O', role: 'acceptor', x: 200, y: 55, atomSymbol: 'O', hintZh: '羰基氧' },
    ],
    bonds: [{ id: 'b_ac', from: 'C_ac', to: 'O_ac', order: 2 }],
    requiredArrows: [
      { fromIds: ['MEOH'], toIds: ['C_ac'], explanationZh: '甲醇氧孤对电子进攻乙酰氯羰基碳' },
      { fromIds: ['PI_ac'], toIds: ['O_ac'], explanationZh: 'C=O π 电子上翻至氧原子形成四面体中间体' },
    ],
  },
  {
    id: 'alkene_hbr',
    level: 6,
    titleZh: '烯烃亲电加成第一步（丙烯 + HBr 马氏规则）',
    categoryZh: '亲电加成',
    difficulty: '基础',
    promptZh: '用两条弯箭头画出丙烯 π 键进攻 HBr 质子生成较稳定仲碳正离子，并同时使 Br⁻ 离去的过程。',
    hintZh: '富含电子的 C=C π 键主动去抓 δ+ 质子 H，同时 H–Br 键电子对流向 Br。',
    equationZh: 'CH₃–CH=CH₂ + H–Br → CH₃–CH⁺–CH₃ + Br⁻',
    productNoteZh: '质子加到端碳 CH₂ 上从而产生更稳定的 2° 碳正离子（马氏规则实质）。',
    sites: [
      { id: 'PI_alk', label: 'C=C π键', role: 'donor', x: 120, y: 150, atomSymbol: 'CH=CH₂', subLabel: 'π', hintZh: '烯烃 π 电子给体' },
      { id: 'H_acid', label: 'H(δ+)', role: 'acceptor', x: 230, y: 100, atomSymbol: 'H', hintZh: 'HBr 酸性端质子' },
      { id: 'B_hbr', label: 'H–Br σ键', role: 'donor', x: 280, y: 100, subLabel: 'σ', hintZh: 'H–Br 成键电子对' },
      { id: 'Br_ion', label: 'Br', role: 'acceptor', x: 335, y: 100, atomSymbol: 'Br', hintZh: '高电负性溴原子' },
    ],
    bonds: [{ id: 'b_hbr', from: 'H_acid', to: 'Br_ion', order: 1 }],
    requiredArrows: [
      { fromIds: ['PI_alk'], toIds: ['H_acid'], explanationZh: '烯烃 π 键进攻 HBr 质子' },
      { fromIds: ['B_hbr'], toIds: ['Br_ion'], explanationZh: 'H–Br 键断裂释放出 Br⁻ 亲核离子' },
    ],
  },
  {
    id: 'sear_nitration',
    level: 7,
    titleZh: '芳环亲电硝化 σ-络合物形成（苯 + NO₂⁺）',
    categoryZh: '芳香亲电取代',
    difficulty: '高阶',
    promptZh: '描绘苯环 π 电子进攻强亲电硝鎓离子 NO₂⁺ 氮中心，并使一根 N=O π 键退让为单键（维持氮八隅体）的过程。',
    hintZh: 'N 原子在 NO₂⁺ 中已有 4 根键（O=N⁺=O），接纳苯环电子时必须把一根 N=O π 电子推给氧！',
    equationZh: 'C₆H₆ + O=N⁺=O → [Wheland σ-络合物]⁺',
    productNoteZh: '生成脱芳构化共振稳定的碳正离子中间体（决速步），随后快速去质子恢复芳香性。',
    sites: [
      { id: 'AR_PI', label: '苯环 π键', role: 'donor', x: 95, y: 145, atomSymbol: 'C₆H₆ (π)', hintZh: '芳环共轭 π 电子' },
      { id: 'N_elec', label: 'N⁺(NO₂⁺)', role: 'acceptor', x: 235, y: 120, atomSymbol: 'N⁺', hintZh: '硝鎓离子缺电子中心' },
      { id: 'PI_no', label: 'N=O π键', role: 'donor', x: 290, y: 105, subLabel: 'π', hintZh: '硝鎓离子 N=O π 键' },
      { id: 'O_no2', label: 'O', role: 'acceptor', x: 345, y: 90, atomSymbol: 'O', hintZh: '端氧原子（受八隅体约束）' },
    ],
    bonds: [{ id: 'b_no', from: 'N_elec', to: 'O_no2', order: 2 }],
    requiredArrows: [
      { fromIds: ['AR_PI'], toIds: ['N_elec'], explanationZh: '苯环 π 键亲核进攻 NO₂⁺ 的中心氮原子' },
      { fromIds: ['PI_no'], toIds: ['O_no2'], explanationZh: 'N=O π 电子转移给端氧，满足第二周期氮八隅体极限' },
    ],
  },
  {
    id: 'carbene_ch_insertion',
    level: 8,
    titleZh: '卡宾 C–H σ 键协同插入（:CH₂ + 烷烃 C–H）',
    categoryZh: '卡宾特征反应',
    difficulty: '高阶',
    promptZh: '单线态亚甲基卡宾可一步插入 C–H 键实现碳链延伸：画出 C–H σ 键向卡宾空 p 轨道配位，以及卡宾孤对电子回馈到 H 成键的协同箭头。',
    hintZh: 'C–H σ 键 → 卡宾碳 :CH₂，同时卡宾碳 :CH₂ → 正在迁移的 H。',
    equationZh: 'R₃C–H + :CH₂ → R₃C–CH₃',
    productNoteZh: '三中心双电子过渡态协同完成，构型基本保持。',
    sites: [
      { id: 'C_alk', label: 'R₃C', role: 'both', x: 90, y: 155, atomSymbol: 'R₃C', hintZh: '烷烃碳原子' },
      { id: 'SIGMA_ch', label: 'C–H σ键', role: 'donor', x: 165, y: 155, subLabel: 'σ', hintZh: 'C–H σ 成键电子对' },
      { id: 'H_mig', label: 'H', role: 'acceptor', x: 240, y: 155, atomSymbol: 'H', hintZh: '被插入迁移的氢原子' },
      { id: 'CH2_carb', label: ':CH₂', role: 'both', x: 165, y: 72, atomSymbol: ':CH₂', subLabel: '空p+LP', hintZh: '亚甲基卡宾' },
    ],
    bonds: [{ id: 'b_ins', from: 'C_alk', to: 'H_mig', order: 1 }],
    requiredArrows: [
      { fromIds: ['SIGMA_ch'], toIds: ['CH2_carb'], explanationZh: 'C–H σ 电子先填充卡宾空 p 轨道建立 C–C 键' },
      { fromIds: ['CH2_carb'], toIds: ['H_mig'], explanationZh: '卡宾孤对电子顺势抓取 H 形成新的 C–H 键' },
    ],
  },
];

export function evaluateUserCurvedArrows(
  challenge: CurvedArrowChallenge,
  userArrows: UserCurvedArrow[]
): CurvedArrowEvaluation {
  const requiredCount = challenge.requiredArrows.length;
  const usedUserIdx = new Set<number>();
  const matchedExplanations: string[] = [];
  const missingExplanations: string[] = [];

  for (const req of challenge.requiredArrows) {
    let foundIdx = -1;
    for (let i = 0; i < userArrows.length; i++) {
      if (usedUserIdx.has(i)) continue;
      const ua = userArrows[i];
      if (req.fromIds.includes(ua.fromSiteId) && req.toIds.includes(ua.toSiteId)) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx >= 0) {
      usedUserIdx.add(foundIdx);
      matchedExplanations.push(`✓ ${req.explanationZh}`);
    } else {
      missingExplanations.push(`✗ 缺失或方向相反：${req.explanationZh}`);
    }
  }

  // Check reversed polarity / extra stray arrows
  const extraCount = Math.max(0, userArrows.length - usedUserIdx.size);
  const reverseHits: string[] = [];
  for (let i = 0; i < userArrows.length; i++) {
    if (usedUserIdx.has(i)) continue;
    const ua = userArrows[i];
    const reversedMatch = challenge.requiredArrows.some(
      (req) => req.fromIds.includes(ua.toSiteId) && req.toIds.includes(ua.fromSiteId)
    );
    if (reversedMatch) {
      reverseHits.push(
        `电子流向画反（弯箭头必须从电子富集给体出发指向缺电子受体，不能从正电荷/缺电子侧画向给体：${ua.fromSiteId} → ${ua.toSiteId}）`
      );
    }
  }

  const matchedCount = matchedExplanations.length;
  const passed = matchedCount === requiredCount && extraCount === 0;
  const rawScore = (matchedCount / Math.max(1, requiredCount)) * 100 - extraCount * 15;
  const scorePct = Math.max(0, Math.min(100, Math.round(rawScore)));

  const diagnostics = [...matchedExplanations, ...reverseHits, ...missingExplanations];
  if (extraCount > 0 && reverseHits.length === 0) {
    diagnostics.push(`⚠ 存在 ${extraCount} 条多余或不符合 BE 守恒的电子转移箭头`);
  }

  const feedbackZh = passed
    ? `全部 ${requiredCount} 条弯箭头完全符合 BE 矩阵电子守恒与反应方向：${challenge.productNoteZh}`
    : matchedCount === requiredCount
      ? '核心电子流已命中，但有多余错误箭头违背八隅体或原子价态守恒，请删改后重试。'
      : `已完成 ${matchedCount}/${requiredCount} 条核心弯箭头。注意弯箭头箭头方向代表电子对去向（富电子 → 缺电子）。`;

  return {
    passed,
    scorePct,
    matchedCount,
    requiredCount,
    feedbackZh,
    diagnostics,
  };
}

// ============================================================
// 2. Stereoisomers, Tautomers & Resonance Contributors
// ============================================================

export interface StereoisomerVariant {
  id: string;
  label: string;
  relationshipZh: string;
  descriptorsText: string;
  relEnergyKj: number;
  graph: ChemGraph;
}

export interface TautomerVariant {
  id: string;
  titleZh: string;
  ruleZh: string;
  deltaGKj: number;
  boltzmannPct: number;
  formula: string;
  graph: ChemGraph;
}

export interface ResonanceVariant {
  id: string;
  titleZh: string;
  weightPct: number;
  octetComplete: boolean;
  noteZh: string;
  graph: ChemGraph;
}

export function canonicalTopologyHash(graph: ChemGraph): string {
  const fromWasm = canonicalTopologyHashWasmSync(graph);
  if (fromWasm !== null) return fromWasm;
  return `${graph.atoms.length}:${graph.bonds.length}:${graph.atoms.map((a) => `${a.atomic_num}:${a.formal_charge}:${a.implicit_h}`).sort().join(',')}`;
}

export function enumerateStereoisomers(graph: ChemGraph): StereoisomerVariant[] {
  return (enumerateStereoisomersWasmSync(graph) as StereoisomerVariant[] | null) ?? [];
}

export function enumerateTautomers(graph: ChemGraph): TautomerVariant[] {
  return (enumerateTautomersWasmSync(graph) as TautomerVariant[] | null) ?? [];
}

export function enumerateResonanceStructures(graph: ChemGraph): ResonanceVariant[] {
  return (enumerateResonanceStructuresWasmSync(graph) as ResonanceVariant[] | null) ?? [];
}
