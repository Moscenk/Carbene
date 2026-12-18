/**
 * 互动「亲手画弯箭头」机理闯关引擎 & 立体异构/互变异构/共振极限式全景展开引擎
 */

import { analyzeGraphLocal, cloneGraph, computeSummary, elementByNum } from './localKernel';
import type { AtomNode, BondEdge, ChemGraph } from './types';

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

function buildAdjMap(graph: ChemGraph) {
  const atomMap = new Map<number, AtomNode>(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ bond: BondEdge; to: number }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ bond: b, to: b.to });
    adj.get(b.to)?.push({ bond: b, to: b.from });
  }
  return { atomMap, adj };
}

function computeWlRanks(graph: ChemGraph): Map<number, string> {
  const { adj } = buildAdjMap(graph);
  let sig = new Map<number, string>();
  for (const a of graph.atoms) {
    sig.set(a.id, `${a.atomic_num}:${a.formal_charge}:${a.implicit_h}`);
  }
  for (let round = 0; round < 5; round++) {
    const next = new Map<number, string>();
    for (const a of graph.atoms) {
      const nbrs = (adj.get(a.id) ?? [])
        .map((n) => `${n.bond.order}-${sig.get(n.to) ?? ''}`)
        .sort();
      next.set(a.id, `${sig.get(a.id)}(${nbrs.join(',')})`);
    }
    sig = next;
  }
  return sig;
}

export function canonicalTopologyHash(graph: ChemGraph): string {
  const ranks = computeWlRanks(graph);
  const atomTokens = graph.atoms
    .map((a) => `${a.atomic_num}:${a.formal_charge}:${a.implicit_h}:${ranks.get(a.id)}`)
    .sort();
  const bondTokens = graph.bonds
    .map((b) => {
      const ra = ranks.get(b.from) ?? '';
      const rb = ranks.get(b.to) ?? '';
      const [lo, hi] = ra <= rb ? [ra, rb] : [rb, ra];
      return `${b.order}:${lo}~${hi}`;
    })
    .sort();
  return `${atomTokens.join('|')}#${bondTokens.join('|')}`;
}

export function enumerateStereoisomers(graph: ChemGraph): StereoisomerVariant[] {
  if (graph.atoms.length === 0) return [];
  const { atomMap, adj } = buildAdjMap(graph);
  const ranks = computeWlRanks(graph);

  // Detect chiral centers: heavy degree 3 or 4 with tetrahedral valence & 4 distinct groups (counting implicit_h==1)
  const chiralAtoms: Array<{ atomId: number; pickBondId: number }> = [];
  for (const a of graph.atoms) {
    if (![6, 7, 14, 15, 16].includes(a.atomic_num)) continue;
    const nbrs = adj.get(a.id) ?? [];
    if (nbrs.some((n) => n.bond.order > 1)) continue;
    if (a.implicit_h > 1) continue;
    const totalSub = nbrs.length + (a.implicit_h === 1 ? 1 : 0);
    if (totalSub !== 4) continue;
    const branchSigs = nbrs.map((n) => `${n.bond.order}:${ranks.get(n.to) ?? ''}`);
    if (a.implicit_h === 1) branchSigs.push('1:H_imp');
    if (new Set(branchSigs).size === 4) {
      // Pick the first single bond attached to this atom for wedge/dash toggle
      const targetBond = nbrs[nbrs.length - 1]?.bond;
      if (targetBond) chiralAtoms.push({ atomId: a.id, pickBondId: targetBond.id });
    }
  }

  // Detect stereogenic C=C double bonds (strictly excluding aromatic rings and small/medium rings <= 7)
  const isBondInSmallOrAromaticRing = (bond: BondEdge, maxRingSize = 7): boolean => {
    const a1 = atomMap.get(bond.from);
    const a2 = atomMap.get(bond.to);
    if (!a1 || !a2) return false;
    if (a1.is_aromatic || a2.is_aromatic) return true;
    const visited = new Set<number>([bond.from]);
    const queue: Array<{ id: number; dist: number }> = [{ id: bond.from, dist: 0 }];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur.dist >= maxRingSize - 1) continue;
      for (const edge of adj.get(cur.id) ?? []) {
        if (edge.bond.id === bond.id) continue;
        if (edge.to === bond.to) return true;
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          queue.push({ id: edge.to, dist: cur.dist + 1 });
        }
      }
    }
    return false;
  };

  const stereoDoubleBonds: Array<{ bond: BondEdge; leftSub?: BondEdge; rightSub?: BondEdge }> = [];
  for (const b of graph.bonds) {
    if (b.order !== 2) continue;
    if (isBondInSmallOrAromaticRing(b, 7)) continue;
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2 || a1.atomic_num !== 6 || a2.atomic_num !== 6) continue;
    const n1 = (adj.get(a1.id) ?? []).filter((x) => x.bond.id !== b.id);
    const n2 = (adj.get(a2.id) ?? []).filter((x) => x.bond.id !== b.id);
    const distinctSide = (list: typeof n1, impH: number) => {
      if (list.length + impH !== 2) return false;
      if (list.length === 2) return ranks.get(list[0].to) !== ranks.get(list[1].to);
      return list.length === 1 && impH === 1;
    };
    if (distinctSide(n1, a1.implicit_h) && distinctSide(n2, a2.implicit_h)) {
      stereoDoubleBonds.push({
        bond: b,
        leftSub: n1[0]?.bond,
        rightSub: n2[0]?.bond,
      });
    }
  }

  const cLimit = Math.min(3, chiralAtoms.length);
  const dLimit = Math.min(2, stereoDoubleBonds.length);
  const totalCombos = 1 << (cLimit + dLimit);

  if (cLimit + dLimit === 0) {
    return [
      {
        id: 'iso-0',
        label: '非手性 / 无顺反异构构型',
        relationshipZh: '当前分子无手性中心或 E/Z 双键',
        descriptorsText: '非手性对称结构',
        relEnergyKj: 0,
        graph: cloneGraph(graph),
      },
    ];
  }

  const variants: StereoisomerVariant[] = [];
  for (let mask = 0; mask < Math.min(16, totalCombos); mask++) {
    const g = cloneGraph(graph);
    const descParts: string[] = [];
    let stericKj = 0;

    for (let ci = 0; ci < cLimit; ci++) {
      const bit = (mask >> ci) & 1;
      const center = chiralAtoms[ci];
      const b = g.bonds.find((x) => x.id === center.pickBondId);
      if (b) b.stereo = bit === 0 ? 'Wedge' : 'Dash';
      descParts.push(`C#${center.atomId} (${bit === 0 ? 'R' : 'S'})`);
      stericKj += bit * 0.4;
    }

    for (let di = 0; di < dLimit; di++) {
      const bit = (mask >> (cLimit + di)) & 1;
      const db = stereoDoubleBonds[di];
      // For cis (Z), slightly higher steric clash (~4.2 kJ/mol vs trans (E)); flip entire substituent subtree on right atom for visual clarity
      if (bit === 1 && db.rightSub) {
        const a2 = g.atoms.find((a) => a.id === db.bond.to);
        const a1 = g.atoms.find((a) => a.id === db.bond.from);
        const subAtomId = db.rightSub.from === db.bond.to ? db.rightSub.to : db.rightSub.from;
        if (a1 && a2) {
          const gAdj = new Map<number, number[]>();
          for (const gb of g.bonds) {
            if (!gAdj.has(gb.from)) gAdj.set(gb.from, []);
            if (!gAdj.has(gb.to)) gAdj.set(gb.to, []);
            gAdj.get(gb.from)!.push(gb.to);
            gAdj.get(gb.to)!.push(gb.from);
          }
          const subIds = new Set<number>([subAtomId]);
          const q = [subAtomId];
          while (q.length > 0) {
            const cur = q.shift()!;
            for (const nb of gAdj.get(cur) ?? []) {
              if (nb === db.bond.to || nb === db.bond.from || subIds.has(nb)) continue;
              subIds.add(nb);
              q.push(nb);
            }
          }
          const vx = a2.pos_2d[0] - a1.pos_2d[0];
          const vy = a2.pos_2d[1] - a1.pos_2d[1];
          const v2 = vx * vx + vy * vy || 1;
          for (const sid of subIds) {
            const subAtom = g.atoms.find((a) => a.id === sid);
            if (!subAtom) continue;
            const wx = subAtom.pos_2d[0] - a1.pos_2d[0];
            const wy = subAtom.pos_2d[1] - a1.pos_2d[1];
            const proj = (wx * vx + wy * vy) / v2;
            const px = a1.pos_2d[0] + proj * vx;
            const py = a1.pos_2d[1] + proj * vy;
            subAtom.pos_2d = [2 * px - subAtom.pos_2d[0], 2 * py - subAtom.pos_2d[1]];
          }
        }
      }
      descParts.push(`C=C#${db.bond.id} (${bit === 0 ? 'E' : 'Z'})`);
      stericKj += bit === 1 ? 4.2 : 0;
    }

    // Relationship relative to mask === 0
    const invertedChiralCount = (() => {
      let c = 0;
      for (let ci = 0; ci < cLimit; ci++) if ((mask >> ci) & 1) c++;
      return c;
    })();
    const flippedDbCount = (() => {
      let d = 0;
      for (let di = 0; di < dLimit; di++) if ((mask >> (cLimit + di)) & 1) d++;
      return d;
    })();

    let relationshipZh = '基准参考构型';
    if (mask > 0) {
      if (invertedChiralCount === cLimit && cLimit > 0 && flippedDbCount === 0) {
        relationshipZh = '对映异构体 (Enantiomer)';
      } else if (cLimit === 0 && flippedDbCount > 0) {
        relationshipZh = '顺反几何异构体 (E/Z)';
      } else {
        relationshipZh = '非对映异构体 (Diastereomer)';
      }
    }

    variants.push({
      id: `iso-${mask}`,
      label: `异构体 #${mask + 1} · ${descParts.join(', ')}`,
      relationshipZh,
      descriptorsText: descParts.join(' · '),
      relEnergyKj: Math.round(stericKj * 10) / 10,
      graph: g,
    });
  }

  return variants;
}

export function enumerateTautomers(graph: ChemGraph): TautomerVariant[] {
  if (graph.atoms.length === 0) return [];
  const results: TautomerVariant[] = [];
  const seenHashes = new Set<string>();

  const baseSum = computeSummary(graph);
  const baseHash = canonicalTopologyHash(graph);
  seenHashes.add(baseHash);
  results.push({
    id: 'taut-0',
    titleZh: '原始画布互变异构形式',
    ruleZh: '基准输入结构',
    deltaGKj: 0,
    boltzmannPct: 100,
    formula: baseSum.formula,
    graph: cloneGraph(graph),
  });

  const tryAddVariant = (g: ChemGraph, titleZh: string, ruleZh: string, deltaGKj: number) => {
    const diag = analyzeGraphLocal(g, false);
    if (diag.graph.overlays.diagnostics.some((d) => d.severity === 'Error')) return;
    const h = canonicalTopologyHash(g);
    if (seenHashes.has(h)) return;
    seenHashes.add(h);
    results.push({
      id: `taut-${results.length}`,
      titleZh,
      ruleZh,
      deltaGKj,
      boltzmannPct: 0,
      formula: computeSummary(g).formula,
      graph: g,
    });
  };

  const { atomMap, adj } = buildAdjMap(graph);

  // Rule 1: Keto -> Enol (C=O + alpha C-H)
  for (const co of graph.bonds) {
    if (co.order !== 2) continue;
    const cAtom = atomMap.get(co.from)?.atomic_num === 6 ? atomMap.get(co.from) : atomMap.get(co.to);
    const oAtom = cAtom?.id === co.from ? atomMap.get(co.to) : atomMap.get(co.from);
    if (!cAtom || !oAtom || oAtom.atomic_num !== 8) continue;
    if ((adj.get(oAtom.id)?.length ?? 0) !== 1) continue;

    for (const alphaEdge of adj.get(cAtom.id) ?? []) {
      if (alphaEdge.bond.order !== 1) continue;
      const alphaC = atomMap.get(alphaEdge.to);
      if (!alphaC || alphaC.atomic_num !== 6 || alphaC.implicit_h < 1) continue;

      const g = cloneGraph(graph);
      const bCo = g.bonds.find((b) => b.id === co.id)!;
      const bAlpha = g.bonds.find((b) => b.id === alphaEdge.bond.id)!;
      const gO = g.atoms.find((a) => a.id === oAtom.id)!;
      const gAlpha = g.atoms.find((a) => a.id === alphaC.id)!;
      bCo.order = 1;
      bAlpha.order = 2;
      gO.implicit_h += 1;
      gAlpha.implicit_h -= 1;

      const isBetaDicarbonyl = (adj.get(alphaC.id) ?? []).some((e) => {
        if (e.to === cAtom.id) return false;
        const nb = atomMap.get(e.to);
        return nb && (adj.get(nb.id) ?? []).some((x) => x.bond.order === 2 && atomMap.get(x.to)?.atomic_num === 8);
      });
      tryAddVariant(
        g,
        '烯醇式 (Enol)',
        '酮–烯醇质子 1,3-迁移',
        isBetaDicarbonyl ? -2.5 : 18.5
      );
    }
  }

  // Rule 2: Enol -> Keto (C=C-OH)
  for (const cc of graph.bonds) {
    if (cc.order !== 2) continue;
    for (const [cOHId, cOtherId] of [[cc.from, cc.to], [cc.to, cc.from]]) {
      const cOH = atomMap.get(cOHId);
      const cOther = atomMap.get(cOtherId);
      if (!cOH || !cOther || cOH.atomic_num !== 6 || cOther.atomic_num !== 6) continue;
      for (const coEdge of adj.get(cOHId) ?? []) {
        if (coEdge.bond.order !== 1) continue;
        const oAt = atomMap.get(coEdge.to);
        if (!oAt || oAt.atomic_num !== 8 || oAt.implicit_h < 1 || (adj.get(oAt.id)?.length ?? 0) !== 1) continue;
        const g = cloneGraph(graph);
        g.bonds.find((b) => b.id === cc.id)!.order = 1;
        g.bonds.find((b) => b.id === coEdge.bond.id)!.order = 2;
        g.atoms.find((a) => a.id === oAt.id)!.implicit_h -= 1;
        g.atoms.find((a) => a.id === cOtherId)!.implicit_h += 1;
        tryAddVariant(g, '酮式 (Keto)', '烯醇–酮互变（热力学优势）', -18.5);
      }
    }
  }

  // Rule 3: Amide <-> Imidic acid (O=C-N-H <-> HO-C=N)
  for (const co of graph.bonds) {
    if (co.order !== 2) continue;
    const cAtom = atomMap.get(co.from)?.atomic_num === 6 ? atomMap.get(co.from) : atomMap.get(co.to);
    const oAtom = cAtom?.id === co.from ? atomMap.get(co.to) : atomMap.get(co.from);
    if (!cAtom || !oAtom || oAtom.atomic_num !== 8) continue;
    for (const cnEdge of adj.get(cAtom.id) ?? []) {
      if (cnEdge.bond.order !== 1) continue;
      const nAt = atomMap.get(cnEdge.to);
      if (!nAt || nAt.atomic_num !== 7 || nAt.implicit_h < 1) continue;
      const g = cloneGraph(graph);
      g.bonds.find((b) => b.id === co.id)!.order = 1;
      g.bonds.find((b) => b.id === cnEdge.bond.id)!.order = 2;
      g.atoms.find((a) => a.id === oAtom.id)!.implicit_h += 1;
      g.atoms.find((a) => a.id === nAt.id)!.implicit_h -= 1;
      tryAddVariant(g, '亚胺酸 / 亚胺醇式 (Imidic Acid)', '酰胺–亚胺酸质子迁移', 22.0);
    }
  }

  // Rule 4: Imine <-> Enamine (C=N + alpha C-H)
  for (const cn of graph.bonds) {
    if (cn.order !== 2) continue;
    const cAtom = atomMap.get(cn.from)?.atomic_num === 6 ? atomMap.get(cn.from) : atomMap.get(cn.to);
    const nAtom = cAtom?.id === cn.from ? atomMap.get(cn.to) : atomMap.get(cn.from);
    if (!cAtom || !nAtom || nAtom.atomic_num !== 7) continue;
    for (const alphaEdge of adj.get(cAtom.id) ?? []) {
      if (alphaEdge.bond.order !== 1) continue;
      const alphaC = atomMap.get(alphaEdge.to);
      if (!alphaC || alphaC.atomic_num !== 6 || alphaC.implicit_h < 1) continue;
      const g = cloneGraph(graph);
      g.bonds.find((b) => b.id === cn.id)!.order = 1;
      g.bonds.find((b) => b.id === alphaEdge.bond.id)!.order = 2;
      g.atoms.find((a) => a.id === nAtom.id)!.implicit_h += 1;
      g.atoms.find((a) => a.id === alphaC.id)!.implicit_h -= 1;
      tryAddVariant(g, '烯胺式 (Enamine)', '亚胺–烯胺质子迁移', 11.5);
    }
  }

  // Compute Boltzmann weights at 298.15 K
  const RT = 8.31446e-3 * 298.15;
  const minG = Math.min(...results.map((r) => r.deltaGKj));
  const rawWeights = results.map((r) => Math.exp(-(r.deltaGKj - minG) / RT));
  const sumW = rawWeights.reduce((s, x) => s + x, 0) || 1;
  results.forEach((r, idx) => {
    r.boltzmannPct = Math.round((rawWeights[idx] / sumW) * 1000) / 10;
  });

  return results;
}

export function enumerateResonanceStructures(graph: ChemGraph): ResonanceVariant[] {
  if (graph.atoms.length === 0) return [];
  const results: ResonanceVariant[] = [
    {
      id: 'res-0',
      titleZh: '主共振贡献式 (基准路易斯结构)',
      weightPct: 100,
      octetComplete: true,
      noteZh: '电荷分离最小、八隅体最完整的主导共振式',
      graph: cloneGraph(graph),
    },
  ];
  const { atomMap, adj } = buildAdjMap(graph);

  // 1. Anionic / Lone-pair π-delocalization: X(=Y) - Z^- (e.g. carboxylate, enolate, nitro)
  for (const dbl of graph.bonds) {
    if (dbl.order !== 2) continue;
    for (const [midId, endYId] of [[dbl.from, dbl.to], [dbl.to, dbl.from]]) {
      const mid = atomMap.get(midId);
      const endY = atomMap.get(endYId);
      if (!mid || !endY) continue;
      for (const negEdge of adj.get(midId) ?? []) {
        if (negEdge.bond.id === dbl.id || negEdge.bond.order !== 1) continue;
        const z = atomMap.get(negEdge.to);
        if (!z) continue;
        if (z.formal_charge === -1 || (z.lone_pairs > 0 && [7, 8, 16].includes(z.atomic_num))) {
          const g = cloneGraph(graph);
          g.bonds.find((b) => b.id === dbl.id)!.order = 1;
          g.bonds.find((b) => b.id === negEdge.bond.id)!.order = 2;
          const gy = g.atoms.find((a) => a.id === endY.id)!;
          const gz = g.atoms.find((a) => a.id === z.id)!;
          gy.formal_charge -= 1;
          gy.lone_pairs += 1;
          gz.formal_charge += 1;
          gz.lone_pairs = Math.max(0, gz.lone_pairs - 1);
          const sameEl = endY.atomic_num === z.atomic_num;
          results.push({
            id: `res-${results.length}`,
            titleZh: sameEl ? '等价负电荷离域共振式' : `两性电荷分离共振式 (${elementByNum(gy.atomic_num).symbol}⁻ / ${elementByNum(gz.atomic_num).symbol}${gz.formal_charge > 0 ? '⁺' : ''})`,
            weightPct: sameEl ? 50 : z.formal_charge === -1 ? 40 : 18,
            octetComplete: true,
            noteZh: sameEl
              ? '完全等价共振杂化，键级 1.5、负电荷均分'
              : '孤对电子向 π* 反键轨道离域，降低亲核/羰基反应能垒',
            graph: g,
          });
        }
      }
    }
  }

  // 2. Carbonyl dipolar polarization resonance: C=O <-> C⁺–O⁻
  for (const b of graph.bonds) {
    if (b.order !== 2) continue;
    const cAt = atomMap.get(b.from)?.atomic_num === 6 ? atomMap.get(b.from) : atomMap.get(b.to);
    const oAt = cAt?.id === b.from ? atomMap.get(b.to) : atomMap.get(b.from);
    if (!cAt || !oAt || ![7, 8].includes(oAt.atomic_num)) continue;
    const g = cloneGraph(graph);
    g.bonds.find((x) => x.id === b.id)!.order = 1;
    const gc = g.atoms.find((a) => a.id === cAt.id)!;
    const go = g.atoms.find((a) => a.id === oAt.id)!;
    gc.formal_charge += 1;
    go.formal_charge -= 1;
    go.lone_pairs += 1;
    results.push({
      id: `res-${results.length}`,
      titleZh: '偶极极化共振式 (C⁺–O⁻ / C⁺–N⁻)',
      weightPct: 12,
      octetComplete: false,
      noteZh: '解释羰基碳 δ⁺ 亲电性的关键次级共振式',
      graph: g,
    });
    break;
  }

  // 3. Aromatic Kekulé alternating single/double bond flip (6-membered benzene-like ring)
  const aroBonds = graph.bonds.filter((b) => {
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    return a1?.is_aromatic || a2?.is_aromatic || b.is_aromatic;
  });
  if (aroBonds.length >= 6) {
    const g = cloneGraph(graph);
    let flipped = 0;
    for (const b of g.bonds) {
      const a1 = g.atoms.find((a) => a.id === b.from);
      const a2 = g.atoms.find((a) => a.id === b.to);
      if ((a1?.is_aromatic && a2?.is_aromatic) || b.is_aromatic) {
        if (b.order === 1) { b.order = 2; flipped++; }
        else if (b.order === 2) { b.order = 1; flipped++; }
      }
    }
    if (flipped >= 4) {
      results.push({
        id: `res-${results.length}`,
        titleZh: 'Kekulé 芳环交替共轭共振式',
        weightPct: 50,
        octetComplete: true,
        noteZh: '芳香 6π 电子完全离域均化为 1.5 级芳环键',
        graph: g,
      });
    }
  }

  // Normalize weights to sum = 100%
  if (results.length > 1) {
    // Rebalance primary weight
    const secSum = results.slice(1).reduce((s, r) => s + r.weightPct, 0);
    results[0].weightPct = Math.max(25, 100 - Math.min(75, secSum));
    const tot = results.reduce((s, r) => s + r.weightPct, 0) || 100;
    for (const r of results) {
      r.weightPct = Math.round((r.weightPct / tot) * 1000) / 10;
    }
  }

  return results;
}
