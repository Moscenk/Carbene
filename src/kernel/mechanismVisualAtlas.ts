/**
 * Carbene 教材级分步反应机理可视化图谱（启发自 PMechDB / RMechDB / Clayden / Shriver & Atkins）
 *
 * 所有孤对电子、未成对自旋自由基、2e 实头弯箭头与 1e 单电子鱼钩均采用「语义几何锚定」：
 * - 孤对电子按方位角 (deg) 自动沿原子外切方向排布（顶部水平 `··`、左右竖直 `:`、斜向正交切线）
 * - 弯箭头起点/终点直接绑定到 `lonePair` / `radical` / `bond` 中点 / `atom` / `midpoint`，
 *   渲染器沿贝塞尔切线精确裁剪端点，彻底杜绝手工估算像素导致的箭头歪斜与孤对错位。
 */

export type MechAtlasDomain = 'carbene' | 'organic' | 'inorganic';

export interface VisualLonePairSpec {
  /** 极角（度，SVG 坐标系：0°=右，-90°=上，90°=下，180°=左） */
  angleDeg: number;
}

export interface VisualRadicalSpec {
  /** 极角（度，SVG 坐标系：0°=右，-90°=上，90°=下，180°=左） */
  angleDeg: number;
  spin?: 'up' | 'down';
}

export interface VisualAtom {
  id: string;
  x: number;
  y: number;
  label: string;
  charge?: string;
  lonePairs?: VisualLonePairSpec[];
  radicals?: VisualRadicalSpec[];
  /** 空 p 轨道瓣（极角方向 deg） */
  emptyOrbital?: { angleDeg: number };
  accent?: 'carbene' | 'metal' | 'leaving' | 'nucleophile';
}

export type VisualBondStyle =
  | 'single'
  | 'double'
  | 'triple'
  | 'wedge'
  | 'dash'
  | 'partial'
  | 'coord';

export interface VisualBond {
  from: string;
  to: string;
  style: VisualBondStyle;
}

export type VisualArrowAnchor =
  | { atom: string }
  | { lonePair: string; index?: number }
  | { radical: string; index?: number }
  | { bond: [string, string] }
  | { midpoint: [string, string] }
  | [number, number];

export interface VisualElectronArrow {
  /** '2e' = 双电子实头弯箭头（红），'1e' = 单电子鱼钩（琥珀橙） */
  kind: '2e' | '1e';
  from: VisualArrowAnchor;
  to: VisualArrowAnchor;
  /** 沿法向弯曲偏移（px；正负控制弧线鼓出方向） */
  bend: number;
  label?: string;
}

export interface VisualCallout {
  x: number;
  y: number;
  text: string;
  tone?: 'info' | 'warn' | 'radical' | 'stereo';
}

export interface MechVisualStep {
  stepNumber: number;
  title: string;
  stageKind: 'reactants' | 'intermediate' | 'transition_state' | 'product';
  bracketBox?: { x: number; y: number; w: number; h: number; isTs?: boolean; topRight?: string };
  plusSigns?: Array<[number, number]>;
  atoms: VisualAtom[];
  bonds: VisualBond[];
  arrows: VisualElectronArrow[];
  callouts?: VisualCallout[];
  caption: string;
}

export interface MechAtlasEntry {
  id: string;
  titleZh: string;
  titleEn: string;
  domain: MechAtlasDomain;
  equationSummary: string;
  electronKindLabel: string;
  sourceRef: string;
  keywords: string[];
  steps: MechVisualStep[];
}

export const MECHANISM_VISUAL_ATLAS: MechAtlasEntry[] = [
  // =========================================================================
  // 1. 卡宾生成：氯仿 + HO- α-消除生成单线态二氯卡宾 (:CCl2)
  // =========================================================================
  {
    id: 'carbene_ccl2_generation',
    titleZh: '二氯卡宾 α-消除生成（CHCl₃ + HO⁻）',
    titleEn: 'Dichlorocarbene Generation via α-Elimination',
    domain: 'carbene',
    equationSummary: 'CHCl₃ + HO⁻ ⇌ [Cl₃C⁻] + H₂O ⟶ :CCl₂ + Cl⁻ + H₂O',
    electronKindLabel: '2e 极性质子转移 + α-消除',
    sourceRef: 'Clayden Ch.40 / PMechDB',
    keywords: ['卡宾', '二氯卡宾', 'ccl2', 'chcl3', '氯仿', 'α-消除', 'carbene', 'alpha-elimination'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：HO⁻ 夺取氯仿酸性 α-H（质子转移）',
        stageKind: 'reactants',
        plusSigns: [[164, 122]],
        atoms: [
          { id: 'o', x: 84, y: 122, label: 'HO', charge: '−', lonePairs: [{ angleDeg: 0 }], accent: 'nucleophile' },
          { id: 'h', x: 226, y: 122, label: 'H' },
          { id: 'c', x: 308, y: 122, label: 'C', accent: 'carbene' },
          { id: 'cl1', x: 360, y: 64, label: 'Cl' },
          { id: 'cl2', x: 392, y: 122, label: 'Cl' },
          { id: 'cl3', x: 360, y: 180, label: 'Cl' },
        ],
        bonds: [
          { from: 'h', to: 'c', style: 'single' },
          { from: 'c', to: 'cl1', style: 'single' },
          { from: 'c', to: 'cl2', style: 'wedge' },
          { from: 'c', to: 'cl3', style: 'dash' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'o' }, to: { atom: 'h' }, bend: -42, label: '2e 夺取 α-H' },
          { kind: '2e', from: { bond: ['h', 'c'] }, to: { atom: 'c' }, bend: -32, label: '电子留在 C 上' },
        ],
        callouts: [
          { x: 260, y: 218, text: '三个 Cl 的强吸电子诱导效应使 CHCl₃ 的 H 具明显酸性 (pKa ≈ 15)', tone: 'info' },
        ],
        caption: '氢氧根离子孤对电子进攻氯仿的酸性氢，C–H 键电子对转移至碳原子，生成三氯甲基负离子中间体 [Cl₃C⁻] 与水。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：[Cl₃C⁻] 中间体发生 α-消除离去 Cl⁻',
        stageKind: 'intermediate',
        bracketBox: { x: 112, y: 38, w: 228, h: 164, topRight: '−' },
        plusSigns: [[378, 122]],
        atoms: [
          { id: 'c', x: 196, y: 122, label: 'C', charge: '−', lonePairs: [{ angleDeg: 180 }], accent: 'carbene' },
          { id: 'cl1', x: 268, y: 66, label: 'Cl', accent: 'leaving' },
          { id: 'cl2', x: 296, y: 122, label: 'Cl' },
          { id: 'cl3', x: 268, y: 178, label: 'Cl' },
          { id: 'h2o', x: 440, y: 122, label: 'H₂O' },
        ],
        bonds: [
          { from: 'c', to: 'cl1', style: 'partial' },
          { from: 'c', to: 'cl2', style: 'single' },
          { from: 'c', to: 'cl3', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c', 'cl1'] }, to: { atom: 'cl1' }, bend: -28, label: 'C–Cl 异裂离去' },
        ],
        callouts: [
          { x: 260, y: 222, text: '同一碳原子上先脱 H⁺ 再脱 Cl⁻（α-消除），碳变为中性二价 6 电子体', tone: 'warn' },
        ],
        caption: '三氯甲基负离子发生慢速决速步 α-消除：一条 C–Cl 键电子对随 Cl⁻ 离去，留下一对孤对电子与一个空 p 轨道。',
      },
      {
        stepNumber: 3,
        title: '步骤 3：生成单线态二氯卡宾（:CCl₂）',
        stageKind: 'product',
        plusSigns: [[286, 122], [392, 122]],
        atoms: [
          {
            id: 'c',
            x: 162,
            y: 122,
            label: 'C',
            lonePairs: [{ angleDeg: -90 }],
            emptyOrbital: { angleDeg: 90 },
            accent: 'carbene',
          },
          { id: 'cl1', x: 96, y: 168, label: 'Cl' },
          { id: 'cl2', x: 228, y: 168, label: 'Cl' },
          { id: 'clm', x: 338, y: 122, label: 'Cl', charge: '−', accent: 'leaving' },
          { id: 'h2o', x: 448, y: 122, label: 'H₂O' },
        ],
        bonds: [
          { from: 'c', to: 'cl1', style: 'single' },
          { from: 'c', to: 'cl2', style: 'single' },
        ],
        arrows: [],
        callouts: [
          { x: 260, y: 218, text: '单线态 (↑↓)：sp² 孤对电子（上）+ 空 2p 轨道（下），兼具亲电与亲核性', tone: 'stereo' },
        ],
        caption: '两个 Cl 的孤对电子可通过 p–p 共轭稳定空 2p 轨道，因此二氯卡宾基态为单线态（自旋成对 ↑↓），下一步与烯烃发生立体专一协同环丙烷化。',
      },
    ],
  },

  // =========================================================================
  // 2. 单线态卡宾协同环丙烷化（:CCl2 + 顺-2-丁烯 -> 立体保持）
  // =========================================================================
  {
    id: 'carbene_singlet_cyclopropanation',
    titleZh: '单线态卡宾协同环丙烷化（:CCl₂ + 顺-2-丁烯）',
    titleEn: 'Singlet Carbene Concerted Cyclopropanation',
    domain: 'carbene',
    equationSummary: ':CCl₂ (↑↓) + (Z)-2-丁烯 ⟶ [协同 TS‡] ⟶ 顺-1,1-二氯-2,3-二甲基环丙烷',
    electronKindLabel: '2e 双向协同环加成（立体专一保持）',
    sourceRef: 'Skell 1956 / Clayden Ch.40',
    keywords: ['单线态', '环丙烷化', 'ccl2', '顺-2-丁烯', '协同', 'singlet', 'cyclopropanation', 'simmons'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：单线态 :CCl₂ 侧向逼近顺-2-丁烯双键',
        stageKind: 'reactants',
        atoms: [
          {
            id: 'c0',
            x: 260,
            y: 74,
            label: 'C',
            lonePairs: [{ angleDeg: 25 }],
            emptyOrbital: { angleDeg: 145 },
            accent: 'carbene',
          },
          { id: 'cl1', x: 194, y: 40, label: 'Cl' },
          { id: 'cl2', x: 326, y: 40, label: 'Cl' },
          { id: 'c2', x: 202, y: 170, label: 'C' },
          { id: 'c3', x: 318, y: 170, label: 'C' },
          { id: 'me1', x: 132, y: 198, label: 'CH₃' },
          { id: 'me2', x: 388, y: 198, label: 'CH₃' },
          { id: 'h1', x: 162, y: 134, label: 'H' },
          { id: 'h2', x: 358, y: 134, label: 'H' },
        ],
        bonds: [
          { from: 'c0', to: 'cl1', style: 'single' },
          { from: 'c0', to: 'cl2', style: 'single' },
          { from: 'c2', to: 'c3', style: 'double' },
          { from: 'c2', to: 'me1', style: 'wedge' },
          { from: 'c3', to: 'me2', style: 'wedge' },
          { from: 'c2', to: 'h1', style: 'dash' },
          { from: 'c3', to: 'h2', style: 'dash' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c2', 'c3'] }, to: { atom: 'c0' }, bend: -36, label: 'π 电子进攻空 p 轨道' },
          { kind: '2e', from: { lonePair: 'c0' }, to: { atom: 'c3' }, bend: 30, label: '孤对反馈给 π*' },
        ],
        callouts: [
          { x: 260, y: 224, text: '两对电子一步协同成键（无自由旋转中间体）', tone: 'stereo' },
        ],
        caption: '烯烃的 HOMO (π 键) 向卡宾空 2p 轨道给电子，同时卡宾 sp² 孤对电子反馈至烯烃 LUMO (π*)，两条 C–C 新键在同一步内协同形成。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：三元环协同过渡态 [⋯]‡',
        stageKind: 'transition_state',
        bracketBox: { x: 126, y: 26, w: 268, h: 184, isTs: true, topRight: '‡' },
        atoms: [
          { id: 'c0', x: 260, y: 76, label: 'C', accent: 'carbene' },
          { id: 'cl1', x: 204, y: 44, label: 'Cl' },
          { id: 'cl2', x: 316, y: 44, label: 'Cl' },
          { id: 'c2', x: 206, y: 162, label: 'C' },
          { id: 'c3', x: 314, y: 162, label: 'C' },
          { id: 'me1', x: 146, y: 188, label: 'CH₃' },
          { id: 'me2', x: 374, y: 188, label: 'CH₃' },
        ],
        bonds: [
          { from: 'c0', to: 'cl1', style: 'single' },
          { from: 'c0', to: 'cl2', style: 'single' },
          { from: 'c0', to: 'c2', style: 'partial' },
          { from: 'c0', to: 'c3', style: 'partial' },
          { from: 'c2', to: 'c3', style: 'partial' },
          { from: 'c2', to: 'me1', style: 'wedge' },
          { from: 'c3', to: 'me2', style: 'wedge' },
        ],
        arrows: [],
        callouts: [
          { x: 260, y: 224, text: '两个甲基始终位于同侧（顺式），C2–C3 无法旋转', tone: 'stereo' },
        ],
        caption: '过渡态中两条 C–C 新键同步缩短、原 C=C 双键拉长，原始烯烃的 (Z)-顺式构型被完全锁定。',
      },
      {
        stepNumber: 3,
        title: '步骤 3：唯一立体产物 —— 顺-1,1-二氯-2,3-二甲基环丙烷',
        stageKind: 'product',
        atoms: [
          { id: 'c0', x: 260, y: 78, label: 'C', accent: 'carbene' },
          { id: 'cl1', x: 206, y: 44, label: 'Cl' },
          { id: 'cl2', x: 314, y: 44, label: 'Cl' },
          { id: 'c2', x: 208, y: 162, label: 'C' },
          { id: 'c3', x: 312, y: 162, label: 'C' },
          { id: 'me1', x: 142, y: 192, label: 'CH₃' },
          { id: 'me2', x: 378, y: 192, label: 'CH₃' },
        ],
        bonds: [
          { from: 'c0', to: 'cl1', style: 'single' },
          { from: 'c0', to: 'cl2', style: 'single' },
          { from: 'c0', to: 'c2', style: 'single' },
          { from: 'c0', to: 'c3', style: 'single' },
          { from: 'c2', to: 'c3', style: 'single' },
          { from: 'c2', to: 'me1', style: 'wedge' },
          { from: 'c3', to: 'me2', style: 'wedge' },
        ],
        arrows: [],
        callouts: [
          { x: 260, y: 222, text: '100% 顺式立体专一保持（Skell 判据：证明卡宾为单线态）', tone: 'stereo' },
        ],
        caption: '产物严格保持顺式构型（两个 CH₃ 均朝前呈楔形键），不生成反式异构体。',
      },
    ],
  },

  // =========================================================================
  // 3. 三线态卡宾 (:CH2, 软件 Logo 本体!) 自由基分步环丙烷化 (Skell 假说)
  // =========================================================================
  {
    id: 'carbene_triplet_skell',
    titleZh: '三线态卡宾自由基环丙烷化（:CH₂ · Skell 假说）',
    titleEn: 'Triplet Methylene (:CH₂) Stepwise Diradical Cyclopropanation',
    domain: 'carbene',
    equationSummary: '↑↑ :CH₂ + (Z)-2-丁烯 ⟶ [1,3-双自由基 ↑↑] ⟶ 键旋转 + ISC ⟶ 顺/反混合环丙烷',
    electronKindLabel: '1e 单电子鱼钩 · 双自由基中间体 + 自旋翻转',
    sourceRef: 'Skell 1956 / RMechDB / Carbene Logo (133.7°)',
    keywords: ['三线态', '双自由基', 'skell', 'ch2', '亚甲基', 'triplet', 'diradical', '鱼钩', '自旋翻转'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：三线态 :CH₂（↑↑）用 1e 鱼钩进攻双键',
        stageKind: 'reactants',
        atoms: [
          {
            id: 'c0',
            x: 204,
            y: 58,
            label: 'CH₂',
            radicals: [
              { angleDeg: 145, spin: 'up' },
              { angleDeg: 35, spin: 'up' },
            ],
            accent: 'carbene',
          },
          { id: 'c2', x: 204, y: 166, label: 'C' },
          { id: 'c3', x: 320, y: 166, label: 'C' },
          { id: 'me1', x: 136, y: 196, label: 'CH₃' },
          { id: 'me2', x: 388, y: 196, label: 'CH₃' },
        ],
        bonds: [
          { from: 'c2', to: 'c3', style: 'double' },
          { from: 'c2', to: 'me1', style: 'wedge' },
          { from: 'c3', to: 'me2', style: 'wedge' },
        ],
        arrows: [
          { kind: '1e', from: { radical: 'c0', index: 0 }, to: { midpoint: ['c0', 'c2'] }, bend: 28, label: '1e 鱼钩成键' },
          { kind: '1e', from: { bond: ['c2', 'c3'] }, to: { midpoint: ['c0', 'c2'] }, bend: 20, label: 'π 键均裂' },
          { kind: '1e', from: { bond: ['c2', 'c3'] }, to: { atom: 'c3' }, bend: -28, label: '1e 落于 C3' },
        ],
        callouts: [
          { x: 260, y: 224, text: '两个未成对电子自旋平行 (↑↑)，泡利不相容原理禁止一步直接关环！', tone: 'radical' },
        ],
        caption: '三线态亚甲基（H–C–H 夹角 133.7°）带有两个平行自旋单电子，只能先通过单电子鱼钩形成一条 C–C 键，同时 π 键均裂在 C3 留下一个单电子。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：[1,3-双自由基中间体] · 单键自由旋转与自旋翻转',
        stageKind: 'intermediate',
        bracketBox: { x: 102, y: 32, w: 316, h: 172, topRight: '↑↑ → ↑↓' },
        atoms: [
          {
            id: 'c0',
            x: 196,
            y: 74,
            label: 'CH₂',
            radicals: [{ angleDeg: 0, spin: 'up' }],
            accent: 'carbene',
          },
          { id: 'c2', x: 196, y: 158, label: 'C' },
          {
            id: 'c3',
            x: 316,
            y: 158,
            label: 'C',
            radicals: [{ angleDeg: -90, spin: 'down' }],
          },
          { id: 'me1', x: 132, y: 184, label: 'CH₃' },
          { id: 'me2', x: 378, y: 128, label: 'CH₃' },
        ],
        bonds: [
          { from: 'c0', to: 'c2', style: 'single' },
          { from: 'c2', to: 'c3', style: 'single' },
          { from: 'c2', to: 'me1', style: 'wedge' },
          { from: 'c3', to: 'me2', style: 'dash' },
        ],
        arrows: [
          { kind: '1e', from: { radical: 'c0', index: 0 }, to: { midpoint: ['c0', 'c3'] }, bend: -22, label: 'ISC 后 1e 偶合' },
          { kind: '1e', from: { radical: 'c3', index: 0 }, to: { midpoint: ['c0', 'c3'] }, bend: 20 },
        ],
        callouts: [
          { x: 260, y: 224, text: 'C2–C3 单键自由旋转速率 > 自旋翻转 (ISC) 速率，导致构型混杂', tone: 'radical' },
        ],
        caption: '在 1,3-双自由基中间体等待系间窜越（ISC，↑↑ → ↑↓）期间，C2–C3 单键快速旋转，使原本顺式的两个甲基转成反式与顺式混合构象。',
      },
      {
        stepNumber: 3,
        title: '步骤 3：关环得到顺式 + 反式-1,2-二甲基环丙烷混合物',
        stageKind: 'product',
        plusSigns: [[260, 126]],
        atoms: [
          { id: 'a0', x: 136, y: 78, label: 'CH₂', accent: 'carbene' },
          { id: 'a1', x: 96, y: 150, label: 'C' },
          { id: 'a2', x: 176, y: 150, label: 'C' },
          { id: 'am1', x: 46, y: 176, label: 'CH₃' },
          { id: 'am2', x: 226, y: 176, label: 'CH₃' },
          { id: 'b0', x: 384, y: 78, label: 'CH₂', accent: 'carbene' },
          { id: 'b1', x: 344, y: 150, label: 'C' },
          { id: 'b2', x: 424, y: 150, label: 'C' },
          { id: 'bm1', x: 294, y: 176, label: 'CH₃' },
          { id: 'bm2', x: 474, y: 176, label: 'CH₃' },
        ],
        bonds: [
          { from: 'a0', to: 'a1', style: 'single' },
          { from: 'a0', to: 'a2', style: 'single' },
          { from: 'a1', to: 'a2', style: 'single' },
          { from: 'a1', to: 'am1', style: 'wedge' },
          { from: 'a2', to: 'am2', style: 'wedge' },
          { from: 'b0', to: 'b1', style: 'single' },
          { from: 'b0', to: 'b2', style: 'single' },
          { from: 'b1', to: 'b2', style: 'single' },
          { from: 'b1', to: 'bm1', style: 'wedge' },
          { from: 'b2', to: 'bm2', style: 'dash' },
        ],
        arrows: [],
        callouts: [
          { x: 136, y: 218, text: '顺式 (cis)', tone: 'info' },
          { x: 384, y: 218, text: '反式 (trans，非立体专一)', tone: 'radical' },
        ],
        caption: '自旋翻转完成后自由基偶合关环，同时得到顺式与反式环丙烷——这就是经典的 Skell 假说，可直接区分单线态与三线态卡宾！',
      },
    ],
  },

  // =========================================================================
  // 4. Wolff 重排（α-重氮酮 -> 酮卡宾 -> 烯酮）
  // =========================================================================
  {
    id: 'carbene_wolff',
    titleZh: 'Wolff 重排（α-重氮酮 → 酮卡宾 → 烯酮）',
    titleEn: 'Wolff Rearrangement via Acylcarbene',
    domain: 'carbene',
    equationSummary: 'R–C(=O)–CH=N₂ ⟶ [R–C(=O)–CH:] + N₂↑ ⟶ R–CH=C=O',
    electronKindLabel: '2e 脱 N₂ + 1,2-烷基迁移',
    sourceRef: 'Arndt–Eistert / Clayden Ch.40',
    keywords: ['wolff', '重氮酮', '烯酮', 'arndt', 'ketene', '酮卡宾'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：光/热/Ag₂O 引发脱除 N₂ 生成酮卡宾',
        stageKind: 'reactants',
        atoms: [
          { id: 'r', x: 96, y: 152, label: 'R' },
          { id: 'c1', x: 178, y: 114, label: 'C' },
          { id: 'o', x: 178, y: 46, label: 'O' },
          { id: 'c2', x: 266, y: 152, label: 'CH', charge: '−', lonePairs: [{ angleDeg: 90 }], accent: 'carbene' },
          { id: 'n1', x: 350, y: 114, label: 'N', charge: '+', accent: 'leaving' },
          { id: 'n2', x: 430, y: 114, label: 'N', accent: 'leaving' },
        ],
        bonds: [
          { from: 'r', to: 'c1', style: 'single' },
          { from: 'c1', to: 'o', style: 'double' },
          { from: 'c1', to: 'c2', style: 'single' },
          { from: 'c2', to: 'n1', style: 'single' },
          { from: 'n1', to: 'n2', style: 'triple' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c2', 'n1'] }, to: { atom: 'n1' }, bend: -28, label: '脱 N₂ 气体' },
        ],
        caption: 'α-重氮酮在光照或 Ag₂O 催化下极易脱除高稳定的 N₂ 分子，在 α-碳上产生缺电子酮卡宾中心。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：酮卡宾中间体发生 1,2-R 基迁移生成烯酮',
        stageKind: 'intermediate',
        bracketBox: { x: 80, y: 26, w: 268, h: 172 },
        plusSigns: [[382, 122]],
        atoms: [
          { id: 'r', x: 114, y: 152, label: 'R' },
          { id: 'c1', x: 196, y: 114, label: 'C' },
          { id: 'o', x: 196, y: 48, label: 'O' },
          { id: 'c2', x: 288, y: 152, label: 'CH', lonePairs: [{ angleDeg: 90 }], emptyOrbital: { angleDeg: -35 }, accent: 'carbene' },
          { id: 'n2', x: 448, y: 122, label: 'N₂↑' },
        ],
        bonds: [
          { from: 'r', to: 'c1', style: 'single' },
          { from: 'c1', to: 'o', style: 'double' },
          { from: 'c1', to: 'c2', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['r', 'c1'] }, to: { atom: 'c2' }, bend: 48, label: '1,2-迁移' },
          { kind: '2e', from: { lonePair: 'c2' }, to: { bond: ['c1', 'c2'] }, bend: -24, label: '孤对成 C=C' },
        ],
        caption: 'R 基团带着成键电子对向卡宾空 p 轨道 1,2-迁移，同时卡宾孤对电子回馈形成 C=C 双键，得到高活性的烯酮 R–CH=C=O。',
      },
    ],
  },

  // =========================================================================
  // 5. Reimer–Tiemann 芳环甲酰化（酚氧负离子 + :CCl2）
  // =========================================================================
  {
    id: 'carbene_reimer_tiemann',
    titleZh: 'Reimer–Tiemann 反应（酚氧负离子 + :CCl₂）',
    titleEn: 'Reimer–Tiemann Formylation with Dichlorocarbene',
    domain: 'carbene',
    equationSummary: 'PhO⁻ + :CCl₂ ⟶ [邻位环己二烯酮中间体] ⟶ 邻羟基苯甲醛',
    electronKindLabel: '2e 芳环亲核进攻亲电卡宾',
    sourceRef: 'Clayden / PMechDB',
    keywords: ['reimer', 'tiemann', '水杨醛', '苯酚', '甲酰化', 'ccl2'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：酚氧负离子邻位碳进攻亲电 :CCl₂',
        stageKind: 'reactants',
        atoms: [
          { id: 'o', x: 192, y: 40, label: 'O', charge: '−', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
          { id: 'c1', x: 192, y: 92, label: 'C' },
          { id: 'c2', x: 250, y: 122, label: 'C' },
          { id: 'c3', x: 250, y: 184, label: 'C' },
          { id: 'c4', x: 192, y: 214, label: 'C' },
          { id: 'c5', x: 134, y: 184, label: 'C' },
          { id: 'c6', x: 134, y: 122, label: 'C' },
          { id: 'ck', x: 374, y: 118, label: 'C', lonePairs: [{ angleDeg: -90 }], emptyOrbital: { angleDeg: 180 }, accent: 'carbene' },
          { id: 'cl1', x: 438, y: 84, label: 'Cl' },
          { id: 'cl2', x: 438, y: 152, label: 'Cl' },
        ],
        bonds: [
          { from: 'o', to: 'c1', style: 'single' },
          { from: 'c1', to: 'c2', style: 'double' },
          { from: 'c2', to: 'c3', style: 'single' },
          { from: 'c3', to: 'c4', style: 'double' },
          { from: 'c4', to: 'c5', style: 'single' },
          { from: 'c5', to: 'c6', style: 'double' },
          { from: 'c6', to: 'c1', style: 'single' },
          { from: 'ck', to: 'cl1', style: 'single' },
          { from: 'ck', to: 'cl2', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'o' }, to: { bond: ['o', 'c1'] }, bend: 26, label: '推电子成 C=O' },
          { kind: '2e', from: { bond: ['c1', 'c2'] }, to: { atom: 'ck' }, bend: -38, label: '邻位进攻 :CCl₂' },
        ],
        caption: '强碱条件下苯酚去质子化为高富电子酚氧负离子，邻位 π 电子直接进攻缺电子单线态 :CCl₂ 的空 p 轨道，生成邻二氯甲基环己二烯酮中间体，再经水解脱 HCl 得水杨醛。',
      },
    ],
  },

  // =========================================================================
  // 6. RMechDB 自由基溴代链增长 (1e 鱼钩)
  // =========================================================================
  {
    id: 'radical_alkane_bromination',
    titleZh: '烷烃自由基溴代链增长（Br• + R–H）',
    titleEn: 'Free-Radical Alkane Bromination Propagation',
    domain: 'carbene',
    equationSummary: 'Br• + R–H ⟶ R• + HBr ; R• + Br₂ ⟶ R–Br + Br•',
    electronKindLabel: '1e 自由基链增长鱼钩（RMechDB）',
    sourceRef: 'RMechDB / Clayden Ch.37',
    keywords: ['自由基', '溴代', 'br2', 'nbs', 'radical', 'hv', '均裂'],
    steps: [
      {
        stepNumber: 1,
        title: '链增长 1：Br• 夺取最弱 C–H 键生成稳定叔/苄基自由基 R•',
        stageKind: 'reactants',
        atoms: [
          { id: 'br', x: 112, y: 122, label: 'Br', radicals: [{ angleDeg: 0, spin: 'up' }], accent: 'carbene' },
          { id: 'h', x: 248, y: 122, label: 'H' },
          { id: 'r', x: 368, y: 122, label: 'C(CH₃)₃' },
        ],
        bonds: [{ from: 'h', to: 'r', style: 'single' }],
        arrows: [
          { kind: '1e', from: { radical: 'br' }, to: { midpoint: ['br', 'h'] }, bend: -26, label: '1e 夺氢' },
          { kind: '1e', from: { bond: ['h', 'r'] }, to: { midpoint: ['br', 'h'] }, bend: 32 },
          { kind: '1e', from: { bond: ['h', 'r'] }, to: { atom: 'r' }, bend: 28, label: '留 1e 在叔碳' },
        ],
        caption: '溴自由基吸热夺氢（过渡态偏产物，Hammond 假说），对叔氢/苄位氢具有极高区域选择性。',
      },
      {
        stepNumber: 2,
        title: '链增长 2：碳自由基 R• 进攻 Br–Br 生成 R–Br 并再生 Br•',
        stageKind: 'intermediate',
        atoms: [
          { id: 'r', x: 116, y: 122, label: '(CH₃)₃C', radicals: [{ angleDeg: 0, spin: 'up' }], accent: 'carbene' },
          { id: 'br1', x: 274, y: 122, label: 'Br' },
          { id: 'br2', x: 386, y: 122, label: 'Br', accent: 'leaving' },
        ],
        bonds: [{ from: 'br1', to: 'br2', style: 'single' }],
        arrows: [
          { kind: '1e', from: { radical: 'r' }, to: { midpoint: ['r', 'br1'] }, bend: -26, label: '1e 成 C–Br' },
          { kind: '1e', from: { bond: ['br1', 'br2'] }, to: { midpoint: ['r', 'br1'] }, bend: 32 },
          { kind: '1e', from: { bond: ['br1', 'br2'] }, to: { atom: 'br2' }, bend: 28, label: '再生 Br•' },
        ],
        caption: '叔丁基自由基与 Br₂ 发生单电子均裂取代，生成溴代烷并再生 Br• 维持链式循环。',
      },
    ],
  },

  // =========================================================================
  // 7. Sₙ2 亲核取代（180° 背面进攻 + 瓦尔登翻转）
  // =========================================================================
  {
    id: 'sn2_walden',
    titleZh: 'Sₙ2 亲核取代（180° 背面进攻与瓦尔登翻转）',
    titleEn: 'SN2 Backside Attack & Walden Inversion',
    domain: 'organic',
    equationSummary: 'HO⁻ + R–Br ⟶ [HO⋯C⋯Br]‡ ⟶ HO–R + Br⁻',
    electronKindLabel: '2e 一步协同背面进攻（构型翻转）',
    sourceRef: 'PMechDB / Clayden Ch.15',
    keywords: ['sn2', '亲核取代', '瓦尔登', 'walden', '溴丁烷', 'naoh', 'ki', 'nacn'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：亲核试剂 HO⁻ 从 C–Br 键 180° 背面进攻 σ* 反键轨道',
        stageKind: 'reactants',
        atoms: [
          { id: 'nu', x: 90, y: 122, label: 'HO', charge: '−', lonePairs: [{ angleDeg: 0 }], accent: 'nucleophile' },
          { id: 'c', x: 256, y: 122, label: 'C', charge: 'δ+' },
          { id: 'br', x: 374, y: 122, label: 'Br', charge: 'δ−', accent: 'leaving' },
          { id: 'r1', x: 274, y: 52, label: 'Pr' },
          { id: 'h1', x: 282, y: 184, label: 'H' },
        ],
        bonds: [
          { from: 'c', to: 'br', style: 'single' },
          { from: 'c', to: 'r1', style: 'wedge' },
          { from: 'c', to: 'h1', style: 'dash' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'nu' }, to: { atom: 'c' }, bend: -32, label: '180° 背面进攻' },
          { kind: '2e', from: { bond: ['c', 'br'] }, to: { atom: 'br' }, bend: -28, label: 'Br⁻ 离去' },
        ],
        caption: '亲核试剂必须沿 C–Br 键延长线 180° 背面进攻 σ*(C–Br) 反键轨道，同步推动 Br⁻ 离去。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：五配位三角双锥过渡态 [HO⋯C⋯Br]‡',
        stageKind: 'transition_state',
        bracketBox: { x: 116, y: 32, w: 288, h: 174, isTs: true, topRight: '‡' },
        atoms: [
          { id: 'nu', x: 158, y: 122, label: 'HO', charge: 'δ−', accent: 'nucleophile' },
          { id: 'c', x: 260, y: 122, label: 'C' },
          { id: 'br', x: 362, y: 122, label: 'Br', charge: 'δ−', accent: 'leaving' },
          { id: 'r1', x: 260, y: 52, label: 'Pr' },
          { id: 'h1', x: 260, y: 188, label: 'H' },
        ],
        bonds: [
          { from: 'nu', to: 'c', style: 'partial' },
          { from: 'c', to: 'br', style: 'partial' },
          { from: 'c', to: 'r1', style: 'single' },
          { from: 'c', to: 'h1', style: 'single' },
        ],
        arrows: [],
        callouts: [{ x: 260, y: 224, text: '三个非反应取代基共面（sp² 平面），随后向右侧“雨伞翻转”', tone: 'stereo' }],
        caption: '过渡态中 C–O 正在形成、C–Br 正在断裂，中心碳呈平面三角双锥构型，随后完成瓦尔登构型翻转。',
      },
    ],
  },

  // =========================================================================
  // 8. E2 反式共平面消除
  // =========================================================================
  {
    id: 'e2_anti',
    titleZh: 'E2 双分子反式共平面消除（t-BuO⁻ + 卤代烃）',
    titleEn: 'E2 Anti-Periplanar Concerted Elimination',
    domain: 'organic',
    equationSummary: 't-BuO⁻ + R–CH₂–CH₂–Br ⟶ R–CH=CH₂ + t-BuOH + Br⁻',
    electronKindLabel: '2e 三箭头一步协同消除',
    sourceRef: 'PMechDB / Clayden Ch.17',
    keywords: ['e2', '消除', 't-buok', 'tbuok', '丁烯', 'elimination'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：强碱夺取 β-H（与离去基 Br 呈 180° 反式共平面）',
        stageKind: 'reactants',
        atoms: [
          { id: 'b', x: 88, y: 54, label: 't-BuO', charge: '−', lonePairs: [{ angleDeg: 0 }], accent: 'nucleophile' },
          { id: 'h', x: 212, y: 54, label: 'H' },
          { id: 'c1', x: 212, y: 132, label: 'C' },
          { id: 'c2', x: 322, y: 132, label: 'C' },
          { id: 'br', x: 322, y: 202, label: 'Br', accent: 'leaving' },
          { id: 'r', x: 136, y: 164, label: 'Et' },
        ],
        bonds: [
          { from: 'h', to: 'c1', style: 'single' },
          { from: 'c1', to: 'c2', style: 'single' },
          { from: 'c2', to: 'br', style: 'single' },
          { from: 'c1', to: 'r', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'b' }, to: { atom: 'h' }, bend: -26, label: '夺取 β-H' },
          { kind: '2e', from: { bond: ['h', 'c1'] }, to: { bond: ['c1', 'c2'] }, bend: -26, label: '形成 π 键' },
          { kind: '2e', from: { bond: ['c2', 'br'] }, to: { atom: 'br' }, bend: -24, label: 'Br⁻ 离去' },
        ],
        callouts: [{ x: 260, y: 230, text: 'β-H 与 Br 呈 180° 反式共平面，轨道重叠最优', tone: 'stereo' }],
        caption: '三根 2e 弯箭头一步协同完成：碱夺取 β-H、C–H 键电子翻折成 C=C π 键、Br⁻ 同步离去。大位阻碱 t-BuOK 优先夺取空间位阻小的端位 β-H（Hofmann 产物）。',
      },
    ],
  },

  // =========================================================================
  // 9. 烯烃 mCPBA 环氧化（蝴蝶式过渡态）
  // =========================================================================
  {
    id: 'alkene_epoxidation_mcpba',
    titleZh: '烯烃 mCPBA 环氧化（Prilezhaev 蝴蝶式过渡态）',
    titleEn: 'Prilezhaev Alkene Epoxidation (Butterfly TS)',
    domain: 'organic',
    equationSummary: 'R–CH=CH₂ + mCPBA ⟶ 环氧化物（外消旋）+ m-ClPhCO₂H',
    electronKindLabel: '2e 协同环状氧转移',
    sourceRef: 'PMechDB / Clayden Ch.19',
    keywords: ['环氧化', 'mcpba', 'prilezhaev', 'epoxidation', '环氧'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：烯烃 π 键进攻过氧酸远端氧（协同蝴蝶式过渡态）',
        stageKind: 'transition_state',
        bracketBox: { x: 108, y: 24, w: 304, h: 188, isTs: true, topRight: '‡' },
        atoms: [
          { id: 'c1', x: 162, y: 176, label: 'C' },
          { id: 'c2', x: 268, y: 176, label: 'C' },
          { id: 'o1', x: 215, y: 104, label: 'O', accent: 'carbene' },
          { id: 'o2', x: 312, y: 82, label: 'O' },
          { id: 'co', x: 370, y: 122, label: 'C(Ar)' },
          { id: 'o3', x: 326, y: 170, label: 'O' },
          { id: 'h', x: 256, y: 50, label: 'H' },
        ],
        bonds: [
          { from: 'c1', to: 'c2', style: 'double' },
          { from: 'c1', to: 'o1', style: 'partial' },
          { from: 'c2', to: 'o1', style: 'partial' },
          { from: 'o1', to: 'o2', style: 'partial' },
          { from: 'o2', to: 'co', style: 'single' },
          { from: 'co', to: 'o3', style: 'double' },
          { from: 'o1', to: 'h', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c1', 'c2'] }, to: { atom: 'o1' }, bend: -28, label: 'π 键进攻 O' },
          { kind: '2e', from: { bond: ['o1', 'o2'] }, to: { bond: ['o2', 'co'] }, bend: -26, label: 'O–O 键断裂' },
        ],
        caption: 'mCPBA 经五元氢键预组织，从烯烃一侧同步转移氧原子（顺式立体专一；对前手性端烯两面等概率进攻生成外消旋环氧化物）。',
      },
    ],
  },

  // =========================================================================
  // 10. 羟醛加成
  // =========================================================================
  {
    id: 'aldol_addition',
    titleZh: '羟醛加成（烯醇负离子进攻羰基）',
    titleEn: 'Aldol Nucleophilic Addition',
    domain: 'organic',
    equationSummary: '烯醇负离子 + R–CHO ⟶ [醇盐中间体] ⟶ β-羟基醛',
    electronKindLabel: '2e C–C 成键亲核加成',
    sourceRef: 'PMechDB / Clayden Ch.26',
    keywords: ['羟醛', 'aldol', '烯醇', '羰基', '加成'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：烯醇负离子 α-碳亲核进攻另一分子醛的羰基碳',
        stageKind: 'reactants',
        atoms: [
          { id: 'o1', x: 98, y: 74, label: 'O', charge: '−', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
          { id: 'c1', x: 146, y: 138, label: 'CH' },
          { id: 'c2', x: 226, y: 138, label: 'CH₂' },
          { id: 'c3', x: 348, y: 138, label: 'C', charge: 'δ+' },
          { id: 'o2', x: 348, y: 66, label: 'O', charge: 'δ−' },
          { id: 'r', x: 422, y: 164, label: 'R' },
        ],
        bonds: [
          { from: 'o1', to: 'c1', style: 'single' },
          { from: 'c1', to: 'c2', style: 'double' },
          { from: 'c3', to: 'o2', style: 'double' },
          { from: 'c3', to: 'r', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'o1' }, to: { bond: ['o1', 'c1'] }, bend: 24, label: '恢复 C=O' },
          { kind: '2e', from: { bond: ['c1', 'c2'] }, to: { atom: 'c3' }, bend: -42, label: '构建 C–C 键' },
          { kind: '2e', from: { bond: ['c3', 'o2'] }, to: { atom: 'o2' }, bend: 24 },
        ],
        caption: '烯醇负离子氧孤对回推恢复 C=O，α-碳亲核进攻醛羰基碳，π 电子上翻至氧生成醇盐中间体，质子化后得 β-羟基羰基化合物。',
      },
    ],
  },

  // =========================================================================
  // 11. 无机机理 1：路易斯酸碱配位加合 (BF3 + :NH3)
  // =========================================================================
  {
    id: 'inorg_lewis_bf3_nh3',
    titleZh: '无机 · 路易斯酸碱配位加合（BF₃ + :NH₃）',
    titleEn: 'Inorganic Lewis Acid–Base Adduct Formation',
    domain: 'inorganic',
    equationSummary: 'BF₃ (平面三角 sp²) + :NH₃ ⟶ F₃B⁻←N⁺H₃ (四面体 sp³)',
    electronKindLabel: '2e 孤对向空 2p 轨道配位',
    sourceRef: 'Shriver & Atkins Inorganic Ch.4',
    keywords: ['路易斯', 'lewis', 'bf3', 'nh3', '配位', '无机', 'adduct'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：NH₃ 孤对电子直接注入 BF₃ 的空 2p 轨道',
        stageKind: 'reactants',
        plusSigns: [[254, 122]],
        atoms: [
          {
            id: 'b',
            x: 152,
            y: 122,
            label: 'B',
            emptyOrbital: { angleDeg: 0 },
            accent: 'metal',
          },
          { id: 'f1', x: 96, y: 68, label: 'F' },
          { id: 'f2', x: 96, y: 176, label: 'F' },
          { id: 'f3', x: 186, y: 56, label: 'F' },
          { id: 'n', x: 364, y: 122, label: 'NH₃', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'b', to: 'f1', style: 'single' },
          { from: 'b', to: 'f2', style: 'single' },
          { from: 'b', to: 'f3', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'n' }, to: { atom: 'b' }, bend: 40, label: '配位给电子' },
        ],
        callouts: [{ x: 260, y: 218, text: '电子对完全由路易斯碱 :NH₃ 提供，形成 B←N 配位共价键', tone: 'info' }],
        caption: 'BF₃ 中心硼为缺电子 6 电子体（平面三角形 sp²），带有一个垂直平面的空 2p 轨道；NH₃ 的孤对电子沿轴向直接进攻形成配位键。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：生成四面体配位加合物 F₃B⁻–N⁺H₃',
        stageKind: 'product',
        atoms: [
          { id: 'b', x: 204, y: 122, label: 'B', charge: '−', accent: 'metal' },
          { id: 'f1', x: 136, y: 74, label: 'F' },
          { id: 'f2', x: 136, y: 172, label: 'F' },
          { id: 'f3', x: 186, y: 52, label: 'F' },
          { id: 'n', x: 336, y: 122, label: 'NH₃', charge: '+', accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'b', to: 'f1', style: 'wedge' },
          { from: 'b', to: 'f2', style: 'dash' },
          { from: 'b', to: 'f3', style: 'single' },
          { from: 'n', to: 'b', style: 'coord' },
        ],
        arrows: [],
        callouts: [{ x: 260, y: 218, text: 'B 杂化由 sp² (120°) 重排为 sp³ 四面体 (109.5°)', tone: 'stereo' }],
        caption: '配位键形成后，B 和 N 均满足八隅体，B 的几何构型由平面三角弯折为四面体。',
      },
    ],
  },

  // =========================================================================
  // 12. 无机机理 2：八面体配合物解离取代 (D 机理)
  // =========================================================================
  {
    id: 'inorg_octahedral_d_sub',
    titleZh: '无机 · 八面体配合物解离取代（[Co(NH₃)₅Cl]²⁺ + H₂O）',
    titleEn: 'Inorganic Octahedral Dissociative (D) Ligand Substitution',
    domain: 'inorganic',
    equationSummary: '[Co(NH₃)₅Cl]²⁺ + H₂O ⟶ [Co(NH₃)₅]³⁺ + Cl⁻ ⟶ [Co(NH₃)₅(H₂O)]³⁺',
    electronKindLabel: '配体解离 (D) · 五配位四方锥中间体',
    sourceRef: 'Shriver & Atkins Inorganic Ch.21',
    keywords: ['配合物', '配体取代', '八面体', 'co', '无机', '解离', 'ligand', 'substitution'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1（决速步）：Co–Cl 配位键异裂解离，Cl⁻ 离去',
        stageKind: 'reactants',
        bracketBox: { x: 82, y: 30, w: 234, h: 176, topRight: '2+' },
        plusSigns: [[364, 122]],
        atoms: [
          { id: 'co', x: 196, y: 122, label: 'Co', accent: 'metal' },
          { id: 'l1', x: 196, y: 54, label: 'NH₃' },
          { id: 'l2', x: 196, y: 190, label: 'NH₃' },
          { id: 'l3', x: 122, y: 100, label: 'NH₃' },
          { id: 'l4', x: 122, y: 146, label: 'NH₃' },
          { id: 'cl', x: 284, y: 122, label: 'Cl', accent: 'leaving' },
          { id: 'w', x: 438, y: 122, label: 'H₂O', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'l1', to: 'co', style: 'single' },
          { from: 'l2', to: 'co', style: 'single' },
          { from: 'l3', to: 'co', style: 'wedge' },
          { from: 'l4', to: 'co', style: 'dash' },
          { from: 'co', to: 'cl', style: 'partial' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['co', 'cl'] }, to: { atom: 'cl' }, bend: -26, label: '慢步解离 Cl⁻' },
        ],
        caption: '低自旋 d⁶ 八面体配合物空间拥挤，先由 Co–Cl 键断裂解离出 Cl⁻（速率仅与配合物浓度有关，与进入配体 H₂O 无关）。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：五配位中间体 [Co(NH₃)₅]³⁺ 被 H₂O 快速捕获',
        stageKind: 'intermediate',
        bracketBox: { x: 82, y: 30, w: 198, h: 176, topRight: '3+' },
        atoms: [
          { id: 'co', x: 196, y: 122, label: 'Co', emptyOrbital: { angleDeg: 0 }, accent: 'metal' },
          { id: 'l1', x: 196, y: 54, label: 'NH₃' },
          { id: 'l2', x: 196, y: 190, label: 'NH₃' },
          { id: 'l3', x: 122, y: 100, label: 'NH₃' },
          { id: 'l4', x: 122, y: 146, label: 'NH₃' },
          { id: 'w', x: 382, y: 122, label: 'H₂O', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'l1', to: 'co', style: 'single' },
          { from: 'l2', to: 'co', style: 'single' },
          { from: 'l3', to: 'co', style: 'wedge' },
          { from: 'l4', to: 'co', style: 'dash' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'w' }, to: { atom: 'co' }, bend: 36, label: '快步配位捕获' },
        ],
        callouts: [{ x: 260, y: 224, text: '五配位四方锥空位直接接纳 H₂O 孤对电子，生成 [Co(NH₃)₅(H₂O)]³⁺', tone: 'info' }],
        caption: '缺配位的五配位中间体 [Co(NH₃)₅]³⁺ 迅速与水分子配位，完成八面体水合取代。',
      },
    ],
  },

  // =========================================================================
  // 13. 无机机理 3：单电子外层氧化还原 (Outer-Sphere SET)
  // =========================================================================
  {
    id: 'inorg_redox_set',
    titleZh: '无机 · 外层单电子氧化还原（Fe²⁺ + [Fe(CN)₆]³⁻）',
    titleEn: 'Inorganic Outer-Sphere Single-Electron Transfer (SET)',
    domain: 'inorganic',
    equationSummary: '[Fe(H₂O)₆]²⁺ + [Fe(CN)₆]³⁻ ⟶ [Fe(H₂O)₆]³⁺ + [Fe(CN)₆]⁴⁻',
    electronKindLabel: '1e 外层电子隧穿（Marcus 理论）',
    sourceRef: 'Marcus Theory / Shriver & Atkins Ch.21',
    keywords: ['氧化还原', 'redox', 'fe', '电子转移', 'marcus', '无机', 'set'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：溶剂化外壳重组后发生 1e 外层电子转移',
        stageKind: 'reactants',
        plusSigns: [[258, 122]],
        atoms: [
          { id: 'fe1', x: 144, y: 122, label: '[Fe(H₂O)₆]', charge: '2+', radicals: [{ angleDeg: -22, spin: 'up' }], accent: 'metal' },
          { id: 'fe2', x: 374, y: 122, label: '[Fe(CN)₆]', charge: '3−', accent: 'carbene' },
        ],
        bonds: [],
        arrows: [
          { kind: '1e', from: { radical: 'fe1' }, to: { atom: 'fe2' }, bend: -46, label: '1e 外层电子转移' },
        ],
        callouts: [
          { x: 260, y: 192, text: '两配合物内配位层均不断键，电子在键长重组匹配后跨配位壳隧穿', tone: 'radical' },
        ],
        caption: '还原剂 Fe(II) 向氧化剂 Fe(III) 转移 1 个电子（1e 鱼钩），自身氧化为 Fe(III)，同时 [Fe(CN)₆]³⁻ 被还原为低自旋 [Fe(CN)₆]⁴⁻。',
      },
    ],
  },

  // =========================================================================
  // 14. Diels–Alder [4+2] 协同环加成
  // =========================================================================
  {
    id: 'diels_alder_4_2',
    titleZh: 'Diels–Alder [4+2] 协同环加成',
    titleEn: 'Diels–Alder [4+2] Cycloaddition',
    domain: 'organic',
    equationSummary: '1,3-丁二烯 (4π) + 亲双烯体 (2π) ⟶ 环己烯衍生物',
    electronKindLabel: '2e 六电子周环协同转移（顺式内型主导）',
    sourceRef: 'Woodward–Hoffmann Rules · Clayden Ch.34',
    keywords: ['diels', 'alder', '4+2', '环加成', '双烯', '周环'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：s-顺式二烯与亲双烯体六中心芳香性过渡态协同闭环',
        stageKind: 'transition_state',
        bracketBox: { x: 86, y: 36, w: 348, h: 170, isTs: true, topRight: '‡' },
        atoms: [
          { id: 'c1', x: 196, y: 74, label: 'CH₂', accent: 'nucleophile' },
          { id: 'c2', x: 138, y: 102, label: 'CH' },
          { id: 'c3', x: 138, y: 150, label: 'CH' },
          { id: 'c4', x: 196, y: 178, label: 'CH₂', accent: 'nucleophile' },
          { id: 'c5', x: 306, y: 74, label: 'CH', accent: 'carbene' },
          { id: 'c6', x: 306, y: 178, label: 'CH–EWG', accent: 'carbene' },
        ],
        bonds: [
          { from: 'c1', to: 'c2', style: 'double' },
          { from: 'c2', to: 'c3', style: 'single' },
          { from: 'c3', to: 'c4', style: 'double' },
          { from: 'c5', to: 'c6', style: 'double' },
          { from: 'c1', to: 'c5', style: 'partial' },
          { from: 'c4', to: 'c6', style: 'partial' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c1', 'c2'] }, to: { midpoint: ['c1', 'c5'] }, bend: -20, label: '新 σ 键' },
          { kind: '2e', from: { bond: ['c5', 'c6'] }, to: { midpoint: ['c4', 'c6'] }, bend: 20, label: '新 σ 键' },
          { kind: '2e', from: { bond: ['c3', 'c4'] }, to: { bond: ['c2', 'c3'] }, bend: -24, label: 'π 键移位' },
        ],
        callouts: [{ x: 260, y: 224, text: '基态热允许 [4πs + 2πs] 协同反应，endo 次级轨道作用占优', tone: 'stereo' }],
        caption: '1,3-丁二烯必须先转至 s-cis 构象，与亲双烯体经芳香性 6π 过渡态一次协同形成 2 条 C–C σ 键与 1 条新 C=C 双键。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：生成六元环己烯产物（立体化学严格保持）',
        stageKind: 'product',
        atoms: [
          { id: 'p1', x: 224, y: 68, label: 'CH₂' },
          { id: 'p2', x: 158, y: 102, label: 'CH' },
          { id: 'p3', x: 158, y: 154, label: 'CH' },
          { id: 'p4', x: 224, y: 188, label: 'CH₂' },
          { id: 'p5', x: 294, y: 154, label: 'CH–EWG' },
          { id: 'p6', x: 294, y: 102, label: 'CH₂' },
        ],
        bonds: [
          { from: 'p1', to: 'p2', style: 'single' },
          { from: 'p2', to: 'p3', style: 'double' },
          { from: 'p3', to: 'p4', style: 'single' },
          { from: 'p4', to: 'p5', style: 'single' },
          { from: 'p5', to: 'p6', style: 'single' },
          { from: 'p6', to: 'p1', style: 'single' },
        ],
        arrows: [],
        callouts: [{ x: 260, y: 224, text: '顺式双烯取代基在环己烯上保持顺式相对构型', tone: 'stereo' }],
        caption: '环加成无中间体生成，亲双烯体上的顺反构型与双烯外内构型 100% 传递到产物六元环。',
      },
    ],
  },

  // =========================================================================
  // 15. SN1 碳正离子单分子亲核取代
  // =========================================================================
  {
    id: 'sn1_carbocation',
    titleZh: 'Sₙ1 单分子亲核取代（碳正离子外消旋化）',
    titleEn: 'Unimolecular Nucleophilic Substitution (SN1)',
    domain: 'organic',
    equationSummary: 'R₃C–Br ⟶ [R₃C⁺] + Br⁻ ⟶ R₃C–Nu (外消旋)',
    electronKindLabel: '2e 分步解离（平面 sp² 碳正离子）',
    sourceRef: 'Ingold Mechanism · Clayden Ch.15',
    keywords: ['sn1', '碳正离子', '单分子', '外消旋', 'solvolysis', '溶剂解'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1（决速步）：C–Br 异裂解离生成平面 sp² 碳正离子',
        stageKind: 'reactants',
        atoms: [
          { id: 'r1', x: 120, y: 80, label: 'Me' },
          { id: 'c', x: 204, y: 122, label: 'C', accent: 'carbene' },
          { id: 'r2', x: 132, y: 174, label: 'Et' },
          { id: 'r3', x: 184, y: 54, label: 'Ph' },
          { id: 'br', x: 326, y: 122, label: 'Br', lonePairs: [{ angleDeg: -90 }, { angleDeg: 90 }], accent: 'leaving' },
        ],
        bonds: [
          { from: 'r1', to: 'c', style: 'wedge' },
          { from: 'r2', to: 'c', style: 'dash' },
          { from: 'r3', to: 'c', style: 'single' },
          { from: 'c', to: 'br', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c', 'br'] }, to: { atom: 'br' }, bend: -28, label: '决速异裂' },
        ],
        callouts: [{ x: 260, y: 222, text: '速率 v = k[R₃C–Br]，极性质子溶剂稳定离去 Br⁻', tone: 'info' }],
        caption: '三级/苄基卤代烃 C–X 键在极性溶剂中自发异裂，无需亲核试剂参与即可完成决速步骤。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：亲核试剂从平面碳正离子两侧等概率进攻',
        stageKind: 'intermediate',
        bracketBox: { x: 108, y: 34, w: 200, h: 172, topRight: '+' },
        plusSigns: [[352, 122]],
        atoms: [
          { id: 'c', x: 206, y: 122, label: 'C', charge: '+', emptyOrbital: { angleDeg: 0 }, accent: 'carbene' },
          { id: 'r1', x: 206, y: 54, label: 'Ph' },
          { id: 'r2', x: 134, y: 158, label: 'Me' },
          { id: 'r3', x: 268, y: 162, label: 'Et' },
          { id: 'nu', x: 422, y: 122, label: 'H₂O', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'r1', to: 'c', style: 'single' },
          { from: 'r2', to: 'c', style: 'single' },
          { from: 'r3', to: 'c', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'nu' }, to: { atom: 'c' }, bend: -32, label: '双面亲核进攻' },
        ],
        callouts: [{ x: 260, y: 222, text: '空 2p 轨道上下叶对称，导致产物发生外消旋化', tone: 'stereo' }],
        caption: '平面 sp² 碳正离子拥有空 2p 轨道，亲核试剂可从左/右两面分别进攻，生成 (R)+(S) 混合构型。',
      },
      {
        stepNumber: 3,
        title: '步骤 3：去质子化得到外消旋替代产物',
        stageKind: 'product',
        atoms: [
          { id: 'c', x: 228, y: 122, label: 'C' },
          { id: 'p1', x: 228, y: 56, label: 'Ph' },
          { id: 'p2', x: 156, y: 160, label: 'Me' },
          { id: 'p3', x: 300, y: 160, label: 'Et' },
          { id: 'oh', x: 320, y: 92, label: 'OH' },
        ],
        bonds: [
          { from: 'p1', to: 'c', style: 'single' },
          { from: 'p2', to: 'c', style: 'wedge' },
          { from: 'p3', to: 'c', style: 'dash' },
          { from: 'c', to: 'oh', style: 'single' },
        ],
        arrows: [],
        callouts: [{ x: 260, y: 222, text: '外消旋混合醇产物 (±)-R₃C–OH', tone: 'stereo' }],
        caption: '溶剂夺取氧鎓质子后得到稳定醇产物，立体化学呈外消旋（伴随少量构型翻转主导的离子对效应）。',
      },
    ],
  },

  // =========================================================================
  // 16. 芳环亲电取代 SEAr（苯硝化 · Wheland σ-络合物）
  // =========================================================================
  {
    id: 'sear_benzene_nitration',
    titleZh: '芳环亲电取代 SᴇAr（苯硝化 · Wheland 中间体）',
    titleEn: 'Electrophilic Aromatic Substitution (Nitration)',
    domain: 'organic',
    equationSummary: 'C₆H₆ + NO₂⁺ ⟶ [Wheland σ-络合物]⁺ ⟶ C₆H₅–NO₂ + H⁺',
    electronKindLabel: '2e 芳环 π 进攻与芳香性恢复',
    sourceRef: 'PMechDB · Clayden Ch.21',
    keywords: ['硝化', 'sear', '芳环', '亲电取代', 'no2', 'hno3', 'h2so4', 'friedel'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1（决速步）：苯环 π 电子进攻硝鎓离子 NO₂⁺ 破坏芳香性',
        stageKind: 'reactants',
        plusSigns: [[292, 122]],
        atoms: [
          { id: 'b1', x: 148, y: 66, label: 'CH' },
          { id: 'b2', x: 204, y: 96, label: 'CH', accent: 'nucleophile' },
          { id: 'b3', x: 204, y: 152, label: 'CH' },
          { id: 'b4', x: 148, y: 182, label: 'CH' },
          { id: 'b5', x: 92, y: 152, label: 'CH' },
          { id: 'b6', x: 92, y: 96, label: 'CH' },
          { id: 'no2', x: 374, y: 122, label: 'NO₂', charge: '+', accent: 'carbene' },
        ],
        bonds: [
          { from: 'b1', to: 'b2', style: 'double' },
          { from: 'b2', to: 'b3', style: 'single' },
          { from: 'b3', to: 'b4', style: 'double' },
          { from: 'b4', to: 'b5', style: 'single' },
          { from: 'b5', to: 'b6', style: 'double' },
          { from: 'b6', to: 'b1', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['b1', 'b2'] }, to: { atom: 'no2' }, bend: -36, label: 'π 进攻 NO₂⁺' },
        ],
        callouts: [{ x: 260, y: 224, text: '由 H₂SO₄/HNO₃ 混酸原位生成强亲电试剂 NO₂⁺', tone: 'info' }],
        caption: '苯环 π 键进攻线形硝鎓离子 NO₂⁺，C2 由 sp² 转为四面体 sp³，形成短暂失去芳香性的阳离子中间体。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：碱夺取 Wheland σ-络合物质子迅速恢复芳香性',
        stageKind: 'intermediate',
        bracketBox: { x: 66, y: 38, w: 230, h: 170, topRight: '+' },
        atoms: [
          { id: 'b1', x: 148, y: 66, label: 'CH', charge: '+' },
          { id: 'b2', x: 204, y: 98, label: 'C', accent: 'carbene' },
          { id: 'no2', x: 262, y: 74, label: 'NO₂' },
          { id: 'h', x: 264, y: 132, label: 'H' },
          { id: 'b3', x: 204, y: 154, label: 'CH' },
          { id: 'b4', x: 148, y: 184, label: 'CH' },
          { id: 'b5', x: 92, y: 154, label: 'CH' },
          { id: 'b6', x: 92, y: 98, label: 'CH' },
          { id: 'base', x: 392, y: 132, label: 'HSO₄', charge: '−', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'b1', to: 'b2', style: 'single' },
          { from: 'b2', to: 'no2', style: 'single' },
          { from: 'b2', to: 'h', style: 'single' },
          { from: 'b2', to: 'b3', style: 'single' },
          { from: 'b3', to: 'b4', style: 'double' },
          { from: 'b4', to: 'b5', style: 'single' },
          { from: 'b5', to: 'b6', style: 'double' },
          { from: 'b6', to: 'b1', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'base' }, to: { atom: 'h' }, bend: -26, label: '夺取质子' },
          { kind: '2e', from: { bond: ['b2', 'h'] }, to: { bond: ['b1', 'b2'] }, bend: -22, label: '重整 6π 芳环' },
        ],
        callouts: [{ x: 260, y: 224, text: '恢复 150 kJ/mol 芳香稳定化能，因此发生取代而非加成', tone: 'stereo' }],
        caption: '弱碱 HSO₄⁻ 夺取同一碳上的质子，C–H σ 电子对回流成环 π 键，芳环快速恢复稳定六隅体。',
      },
      {
        stepNumber: 3,
        title: '步骤 3：得到硝基苯产物 + H₂SO₄ 催化剂再生',
        stageKind: 'product',
        plusSigns: [[336, 122]],
        atoms: [
          { id: 'b1', x: 180, y: 66, label: 'CH' },
          { id: 'b2', x: 236, y: 98, label: 'C–NO₂' },
          { id: 'b3', x: 236, y: 154, label: 'CH' },
          { id: 'b4', x: 180, y: 184, label: 'CH' },
          { id: 'b5', x: 124, y: 154, label: 'CH' },
          { id: 'b6', x: 124, y: 98, label: 'CH' },
          { id: 'acid', x: 404, y: 122, label: 'H₂SO₄' },
        ],
        bonds: [
          { from: 'b1', to: 'b2', style: 'double' },
          { from: 'b2', to: 'b3', style: 'single' },
          { from: 'b3', to: 'b4', style: 'double' },
          { from: 'b4', to: 'b5', style: 'single' },
          { from: 'b5', to: 'b6', style: 'double' },
          { from: 'b6', to: 'b1', style: 'single' },
        ],
        arrows: [],
        callouts: [{ x: 260, y: 224, text: '取代硝基（–NO₂）强吸电子钝化芳环，抑制过度二硝化', tone: 'info' }],
        caption: '生成淡黄色硝基苯，硫酸作为质子转移催化剂循环再生。',
      },
    ],
  },

  // =========================================================================
  // 17. 格氏试剂 107° 羰基亲核加成
  // =========================================================================
  {
    id: 'grignard_carbonyl_addition',
    titleZh: '格氏试剂（RMgBr）Bürgi–Dunitz 107° 羰基加成',
    titleEn: 'Grignard Reagent Nucleophilic Carbonyl Addition',
    domain: 'organic',
    equationSummary: 'R₂C=O + R′–MgBr ⟶ [R₂R′C–O⁻ MgBr⁺] ⟶ R₂R′C–OH',
    electronKindLabel: '2e C–Mg σ 键极性亲核进攻',
    sourceRef: 'Clayden Ch.9 / Ch.12',
    keywords: ['格氏', 'grignard', 'rmgbr', 'mgbr', '羰基加成'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：极化 C(δ⁻)–Mg(δ⁺) 沿 107° 轨道进攻羰基 π*',
        stageKind: 'reactants',
        atoms: [
          { id: 'c', x: 196, y: 120, label: 'C', accent: 'carbene' },
          { id: 'o', x: 196, y: 54, label: 'O', lonePairs: [{ angleDeg: -135 }, { angleDeg: -45 }], accent: 'leaving' },
          { id: 'r1', x: 122, y: 156, label: 'Ph' },
          { id: 'r2', x: 266, y: 156, label: 'H' },
          { id: 'rc', x: 356, y: 154, label: 'R′', charge: 'δ−', accent: 'nucleophile' },
          { id: 'mg', x: 438, y: 154, label: 'MgBr', charge: 'δ+' },
        ],
        bonds: [
          { from: 'c', to: 'o', style: 'double' },
          { from: 'r1', to: 'c', style: 'single' },
          { from: 'r2', to: 'c', style: 'single' },
          { from: 'rc', to: 'mg', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['rc', 'mg'] }, to: { atom: 'c' }, bend: 28, label: '107° 成 C–C 键' },
          { kind: '2e', from: { bond: ['c', 'o'] }, to: { atom: 'o' }, bend: -26, label: 'π 归 O⁻' },
        ],
        callouts: [{ x: 260, y: 222, text: '必须无水无氧（THF/Et₂O），微量水/质子会立即淬灭 RMgBr', tone: 'warn' }],
        caption: '高极化的 R′–MgBr σ 电子对进攻缺电子羰基碳，同时 C=O π 电子退至氧原子形成四面体镁盐醇氧中间体。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：酸性水溶液（NH₄Cl/H₃O⁺）淬灭质子化得醇',
        stageKind: 'intermediate',
        atoms: [
          { id: 'c', x: 210, y: 124, label: 'C' },
          { id: 'o', x: 210, y: 60, label: 'O', charge: '−', lonePairs: [{ angleDeg: 0 }, { angleDeg: 180 }], accent: 'nucleophile' },
          { id: 'r1', x: 136, y: 162, label: 'Ph' },
          { id: 'r2', x: 210, y: 192, label: 'R′' },
          { id: 'r3', x: 282, y: 162, label: 'H' },
          { id: 'hp', x: 356, y: 60, label: 'H–OH₂', charge: '+' },
        ],
        bonds: [
          { from: 'c', to: 'o', style: 'single' },
          { from: 'c', to: 'r1', style: 'single' },
          { from: 'c', to: 'r2', style: 'wedge' },
          { from: 'c', to: 'r3', style: 'dash' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'o', index: 0 }, to: { atom: 'hp' }, bend: -26, label: '质子化淬灭' },
        ],
        callouts: [{ x: 260, y: 222, text: '温和 NH₄Cl 水溶液质子化得到二级醇产物（避免强酸脱水）', tone: 'stereo' }],
        caption: '醇氧负离子攫取弱酸质子，生成构筑全新 C–C 单键后的高附加值醇类产物。',
      },
    ],
  },

  // =========================================================================
  // 18. Fischer 酸催化酯化反应
  // =========================================================================
  {
    id: 'fischer_esterification',
    titleZh: 'Fischer 酸催化酯化（加成–消除四面体机理）',
    titleEn: 'Fischer Acid-Catalyzed Esterification',
    domain: 'organic',
    equationSummary: 'RCOOH + R′OH ⇌ RCOOR′ + H₂O (H⁺ 催化)',
    electronKindLabel: '2e 可逆质子化–亲核加成–脱水消除',
    sourceRef: 'Clayden Ch.10',
    keywords: ['fischer', '酯化', 'esterification', '羧酸', '酯'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：酸催化剂质子化羰基氧，大幅增强羰基碳亲电性',
        stageKind: 'reactants',
        atoms: [
          { id: 'r', x: 112, y: 146, label: 'R' },
          { id: 'c', x: 184, y: 120, label: 'C', accent: 'carbene' },
          { id: 'o1', x: 184, y: 54, label: 'O', lonePairs: [{ angleDeg: 0 }], accent: 'nucleophile' },
          { id: 'oh', x: 256, y: 146, label: 'OH' },
          { id: 'hp', x: 356, y: 54, label: 'H⁺' },
        ],
        bonds: [
          { from: 'r', to: 'c', style: 'single' },
          { from: 'c', to: 'o1', style: 'double' },
          { from: 'c', to: 'oh', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'o1' }, to: { atom: 'hp' }, bend: -26, label: '质子化活化' },
        ],
        callouts: [{ x: 260, y: 222, text: '中性醇是弱亲核试剂，必须先质子化羰基降低 LUMO 能量', tone: 'info' }],
        caption: '酸催化质子化发生在电负性更高的 sp² 羰基氧上，形成共振稳定的正离子活化中间体。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：醇分子 R′OH 亲核进攻质子化羰基形成四面体中间体',
        stageKind: 'intermediate',
        bracketBox: { x: 86, y: 34, w: 224, h: 170, topRight: '+' },
        atoms: [
          { id: 'r', x: 118, y: 148, label: 'R' },
          { id: 'c', x: 188, y: 120, label: 'C', accent: 'carbene' },
          { id: 'oh1', x: 188, y: 56, label: 'OH', charge: '+' },
          { id: 'oh2', x: 258, y: 148, label: 'OH' },
          { id: 'roh', x: 374, y: 120, label: 'R′OH', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'r', to: 'c', style: 'single' },
          { from: 'c', to: 'oh1', style: 'double' },
          { from: 'c', to: 'oh2', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'roh' }, to: { atom: 'c' }, bend: 28, label: '四面体加成' },
          { kind: '2e', from: { bond: ['c', 'oh1'] }, to: { atom: 'oh1' }, bend: -24, label: 'π 电子归氧' },
        ],
        callouts: [{ x: 260, y: 222, text: '过量醇或共沸分水（Dean–Stark）驱动可逆平衡向酯移动', tone: 'info' }],
        caption: '醇孤对电子亲核进攻活化羰基碳，π 电子退回质子化羟基，转为电中性的半原酸酯四面体中间体。',
      },
      {
        stepNumber: 3,
        title: '步骤 3：质子转移后消除优良离去基 H₂O 得到酯产物',
        stageKind: 'product',
        atoms: [
          { id: 'r', x: 132, y: 146, label: 'R' },
          { id: 'c', x: 204, y: 120, label: 'C' },
          { id: 'oh', x: 204, y: 56, label: 'OH', lonePairs: [{ angleDeg: 0 }], accent: 'nucleophile' },
          { id: 'or', x: 274, y: 152, label: 'OR′' },
          { id: 'w', x: 304, y: 84, label: 'OH₂', charge: '+', accent: 'leaving' },
        ],
        bonds: [
          { from: 'r', to: 'c', style: 'single' },
          { from: 'c', to: 'oh', style: 'single' },
          { from: 'c', to: 'or', style: 'single' },
          { from: 'c', to: 'w', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'oh' }, to: { bond: ['c', 'oh'] }, bend: -26, label: '推动离去' },
          { kind: '2e', from: { bond: ['c', 'w'] }, to: { atom: 'w' }, bend: -24, label: '脱去 H₂O' },
        ],
        callouts: [{ x: 260, y: 222, text: '保留的酰氧基来自醇 R′OH（¹⁸O 同位素示踪证实）', tone: 'stereo' }],
        caption: '一个羟基质子化变为优良离去基 H₂O，邻近羟基孤对电子回落重建 C=O 双键并将水分子挤出。',
      },
    ],
  },

  // =========================================================================
  // 19. Wittig 磷叶立德烯烃化反应
  // =========================================================================
  {
    id: 'wittig_olefination',
    titleZh: 'Wittig 磷叶立德烯烃化（氧杂磷环丁烷）',
    titleEn: 'Wittig Olefination via Oxaphosphetane',
    domain: 'organic',
    equationSummary: 'R₂C=O + Ph₃P⁺–C⁻HR′ ⟶ [氧杂磷环丁烷] ⟶ R₂C=CHR′ + Ph₃P=O',
    electronKindLabel: '2e [2+2] / 逆-[2+2] 四元环裂解（Ph₃P=O 驱动）',
    sourceRef: 'Vedejs Mechanism · Clayden Ch.27',
    keywords: ['wittig', '叶立德', 'ylide', '烯烃化', 'ph3p', '磷叶立德'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：磷叶立德与羰基 [2+2] 环加成生成四元氧杂磷环丁烷',
        stageKind: 'reactants',
        atoms: [
          { id: 'c1', x: 158, y: 84, label: 'R₂C', accent: 'carbene' },
          { id: 'o', x: 282, y: 84, label: 'O', lonePairs: [{ angleDeg: 90 }], accent: 'nucleophile' },
          { id: 'c2', x: 158, y: 158, label: 'CHR′', charge: '−', lonePairs: [{ angleDeg: -90 }], accent: 'nucleophile' },
          { id: 'p', x: 282, y: 158, label: 'Ph₃P', charge: '+' },
        ],
        bonds: [
          { from: 'c1', to: 'o', style: 'double' },
          { from: 'c2', to: 'p', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'c2' }, to: { atom: 'c1' }, bend: -24, label: '碳亲核进攻' },
          { kind: '2e', from: { bond: ['c1', 'o'] }, to: { atom: 'p' }, bend: -26, label: 'P–O 成键闭环' },
        ],
        callouts: [{ x: 260, y: 222, text: '非稳定型叶立德低温下优先得 (Z)-烯烃；稳定型叶立德得 (E)-烯烃', tone: 'stereo' }],
        caption: '叶立德碳负离子与羰基协同或经异步闭合形成四元氧杂磷环丁烷中间体。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：四元氧杂磷环丁烷协同顺式消除（逆-[2+2]）',
        stageKind: 'intermediate',
        bracketBox: { x: 112, y: 52, w: 296, h: 142 },
        atoms: [
          { id: 'c1', x: 178, y: 86, label: 'R₂C' },
          { id: 'o', x: 308, y: 86, label: 'O' },
          { id: 'c2', x: 178, y: 156, label: 'CHR′' },
          { id: 'p', x: 308, y: 156, label: 'Ph₃P' },
        ],
        bonds: [
          { from: 'c1', to: 'o', style: 'single' },
          { from: 'o', to: 'p', style: 'single' },
          { from: 'p', to: 'c2', style: 'single' },
          { from: 'c2', to: 'c1', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c2', 'p'] }, to: { bond: ['c1', 'c2'] }, bend: 24, label: '生成 C=C 双键' },
          { kind: '2e', from: { bond: ['c1', 'o'] }, to: { bond: ['o', 'p'] }, bend: -24, label: '生成强 P=O 键' },
        ],
        callouts: [{ x: 260, y: 222, text: '热力学总驱动力来自超强三苯基氧膦键（BDE ≈ 540 kJ/mol）', tone: 'info' }],
        caption: '四元环发生逆-[2+2] 顺式分解，位置专一地把 C=O 原位替换为 C=C 双键（无双键异构位置模糊）。',
      },
      {
        stepNumber: 3,
        title: '步骤 3：专一位置生成目标烯烃 + Ph₃P=O 副产物',
        stageKind: 'product',
        plusSigns: [[274, 122]],
        atoms: [
          { id: 'c1', x: 120, y: 122, label: 'R₂C' },
          { id: 'c2', x: 224, y: 122, label: 'CHR′' },
          { id: 'p', x: 344, y: 122, label: 'Ph₃P' },
          { id: 'o', x: 432, y: 122, label: 'O' },
        ],
        bonds: [
          { from: 'c1', to: 'c2', style: 'double' },
          { from: 'p', to: 'o', style: 'double' },
        ],
        arrows: [],
        callouts: [{ x: 260, y: 222, text: 'C=C 严格锁定在原羰基位置，不会发生重排移位', tone: 'stereo' }],
        caption: '反应不可逆，Ph₃P=O 沉淀或柱层析除去后即得单一区域异构烯烃。',
      },
    ],
  },

  // =========================================================================
  // 20. Suzuki–Miyaura 钯催化交叉偶联循环
  // =========================================================================
  {
    id: 'suzuki_miyaura_coupling',
    titleZh: 'Suzuki–Miyaura 钯催化交叉偶联循环',
    titleEn: 'Suzuki–Miyaura Pd-Catalyzed Cross-Coupling',
    domain: 'organic',
    equationSummary: 'Ar¹–Br + Ar²–B(OH)₂ + OH⁻ ⟶ Ar¹–Ar² (Pd⁰ 催化)',
    electronKindLabel: '2e 氧化加成 → 碱活化转金属 → 还原消除',
    sourceRef: 'Nobel 2010 · Clayden Ch.40',
    keywords: ['suzuki', 'miyaura', 'pd', '偶联', '硼酸', 'pd(pph3)4'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：Pd(0) 对 Ar¹–Br 发生氧化加成（0 → +2 价）',
        stageKind: 'reactants',
        plusSigns: [[254, 122]],
        atoms: [
          { id: 'pd', x: 146, y: 122, label: 'L₂Pd⁰', lonePairs: [{ angleDeg: 0 }], accent: 'metal' },
          { id: 'ar1', x: 332, y: 122, label: 'Ar¹' },
          { id: 'br', x: 416, y: 122, label: 'Br', accent: 'leaving' },
        ],
        bonds: [
          { from: 'ar1', to: 'br', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'pd' }, to: { atom: 'ar1' }, bend: -30, label: 'Pd(0) 插入' },
          { kind: '2e', from: { bond: ['ar1', 'br'] }, to: { atom: 'pd' }, bend: 30, label: 'Br⁻ 配位' },
        ],
        callouts: [{ x: 260, y: 222, text: '活性排序 Ar–I > Ar–OTf ≈ Ar–Br >> Ar–Cl（富电子大位阻膦加速 Ar–Cl）', tone: 'info' }],
        caption: '低配位 14e L₂Pd(0) 物种切入 Ar¹–Br 键，形成平面四方 Ar¹–Pd(II)–Br 氧化加成配合物。',
      },
      {
        stepNumber: 2,
        title: '步骤 2（核心亮点）：碱活化硼酸成四配位硼酸盐并发生转金属',
        stageKind: 'intermediate',
        atoms: [
          { id: 'ar1', x: 132, y: 122, label: 'Ar¹' },
          { id: 'pd', x: 212, y: 122, label: 'Pd(II)', accent: 'metal' },
          { id: 'oh', x: 212, y: 62, label: 'OH' },
          { id: 'b', x: 308, y: 122, label: 'B(OH)₃', charge: '−', accent: 'nucleophile' },
          { id: 'ar2', x: 398, y: 122, label: 'Ar²' },
        ],
        bonds: [
          { from: 'ar1', to: 'pd', style: 'single' },
          { from: 'pd', to: 'oh', style: 'single' },
          { from: 'pd', to: 'b', style: 'partial' },
          { from: 'b', to: 'ar2', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['b', 'ar2'] }, to: { atom: 'pd' }, bend: -32, label: '构型保持转金属' },
        ],
        callouts: [{ x: 260, y: 222, text: '无碱不发生反应！HO⁻ 生成 Pd–OH / Ar²–B(OH)₃⁻ 显著提高芳基负电性', tone: 'warn' }],
        caption: '碱（OH⁻/CO₃²⁻/F⁻）活化中性硼酸为高亲核性四配位硼酸盐或生成 Pd–OH，促使 Ar² 顺式转移至 Pd(II) 中心。',
      },
      {
        stepNumber: 3,
        title: '步骤 3：顺式配合物还原消除构建联芳 Ar¹–Ar² 并再生 Pd(0)',
        stageKind: 'product',
        plusSigns: [[330, 122]],
        atoms: [
          { id: 'ar1', x: 146, y: 84, label: 'Ar¹' },
          { id: 'pd', x: 214, y: 122, label: 'L₂Pd(II)', accent: 'metal' },
          { id: 'ar2', x: 146, y: 162, label: 'Ar²' },
          { id: 'prod', x: 404, y: 122, label: 'Ar¹–Ar²' },
        ],
        bonds: [
          { from: 'ar1', to: 'pd', style: 'single' },
          { from: 'ar2', to: 'pd', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['ar1', 'pd'] }, to: { atom: 'ar2' }, bend: 24, label: '顺式 C–C 偶联' },
          { kind: '2e', from: { bond: ['ar2', 'pd'] }, to: { atom: 'pd' }, bend: 24, label: 'Pd(II) → Pd(0)' },
        ],
        callouts: [{ x: 260, y: 222, text: '温和兼容水分、温和碱及众多官能团，毒理副产物 B(OH)₃ 易水洗除去', tone: 'stereo' }],
        caption: 'Ar¹ 与 Ar² 在钯中心处于顺位（cis）时迅速发生还原消除，放出目标联芳化合物并再生 Pd(0) 继续催化循环。',
      },
    ],
  },

  // =========================================================================
  // 21. Claisen 酯缩合反应
  // =========================================================================
  {
    id: 'claisen_condensation',
    titleZh: 'Claisen 酯缩合反应（β-酮酸酯合成）',
    titleEn: 'Claisen Ester Condensation',
    domain: 'organic',
    equationSummary: '2 RCH₂COOR′ + NaOEt ⟶ β-酮酸酯烯醇钠盐 ⟶(H⁺) β-酮酸酯',
    electronKindLabel: '2e 烯醇负离子亲核酰基取代 + 酸碱驱动',
    sourceRef: 'Clayden Ch.26',
    keywords: ['claisen', '缩合', 'β-酮酯', 'naoet', '烯醇负离子'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：酯烯醇负离子进攻第二分子酯羰基（加成生成四面体中间体）',
        stageKind: 'reactants',
        atoms: [
          { id: 'c1', x: 126, y: 122, label: 'CH', charge: '−', lonePairs: [{ angleDeg: -90 }], accent: 'nucleophile' },
          { id: 'co1', x: 64, y: 122, label: 'CO₂Et' },
          { id: 'c2', x: 274, y: 122, label: 'C', accent: 'carbene' },
          { id: 'o2', x: 274, y: 56, label: 'O', accent: 'leaving' },
          { id: 'r', x: 274, y: 186, label: 'CH₂R' },
          { id: 'oet', x: 356, y: 122, label: 'OEt', accent: 'leaving' },
        ],
        bonds: [
          { from: 'co1', to: 'c1', style: 'single' },
          { from: 'c2', to: 'o2', style: 'double' },
          { from: 'c2', to: 'r', style: 'single' },
          { from: 'c2', to: 'oet', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'c1' }, to: { atom: 'c2' }, bend: -28, label: '亲核酰基加成' },
          { kind: '2e', from: { bond: ['c2', 'o2'] }, to: { atom: 'o2' }, bend: -22, label: 'π 电子归 O⁻' },
        ],
        callouts: [{ x: 260, y: 222, text: '须使用与酯烷氧基匹配的醇盐（如 EtO⁻ 配乙酯）防止酯交换混杂', tone: 'warn' }],
        caption: '一分子酯在等当量强碱作用下生成碳端亲核的烯醇负离子，进攻另一分子酯羰基碳。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：消除 EtO⁻ 后立即被 EtO⁻ 夺取活性亚甲基 α-H 推动平衡完全右移',
        stageKind: 'intermediate',
        atoms: [
          { id: 'c2', x: 214, y: 122, label: 'C' },
          { id: 'o2', x: 214, y: 56, label: 'O', charge: '−', lonePairs: [{ angleDeg: 0 }], accent: 'nucleophile' },
          { id: 'oet', x: 288, y: 154, label: 'OEt', accent: 'leaving' },
          { id: 'c1', x: 138, y: 154, label: 'CH₂CO₂Et' },
        ],
        bonds: [
          { from: 'c2', to: 'o2', style: 'single' },
          { from: 'c2', to: 'oet', style: 'single' },
          { from: 'c2', to: 'c1', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'o2' }, to: { bond: ['c2', 'o2'] }, bend: -24, label: '重建 C=O' },
          { kind: '2e', from: { bond: ['c2', 'oet'] }, to: { atom: 'oet' }, bend: -22, label: 'EtO⁻ 离去' },
        ],
        callouts: [{ x: 260, y: 222, text: '后步 EtO⁻ 不可逆夺取 α-质子（pKa ≈ 11 < 16）才是反应总驱动力！', tone: 'info' }],
        caption: '四面体中间体消除 EtO⁻ 生成 β-酮酸酯后，EtO⁻ 立即将其烯醇化锁定在产物端，最后酸化释放成品。',
      },
    ],
  },

  // =========================================================================
  // 22. Beckmann 肟反式迁移重排
  // =========================================================================
  {
    id: 'beckmann_rearrangement',
    titleZh: 'Beckmann 肟重排（己内酰胺工业路线）',
    titleEn: 'Beckmann Oxime-to-Amide Rearrangement',
    domain: 'organic',
    equationSummary: 'R₂C=N–OH + H⁺ ⟶ [反位 R 1,2-迁移伴脱水] ⟶ R–C(=O)–NH–R',
    electronKindLabel: '2e 反式立体专一 1,2-协同迁移',
    sourceRef: 'Clayden Ch.36 / 尼龙-6 单体合成',
    keywords: ['beckmann', '重排', '肟', '内酰胺', 'oxime'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：与 –OH₂⁺ 呈 180° 反位的烷基同步迁移并挤出 H₂O',
        stageKind: 'reactants',
        atoms: [
          { id: 'r1', x: 132, y: 76, label: 'R¹', accent: 'nucleophile' },
          { id: 'c', x: 204, y: 122, label: 'C' },
          { id: 'r2', x: 132, y: 168, label: 'R²' },
          { id: 'n', x: 300, y: 122, label: 'N', accent: 'carbene' },
          { id: 'w', x: 378, y: 166, label: 'OH₂', charge: '+', accent: 'leaving' },
        ],
        bonds: [
          { from: 'r1', to: 'c', style: 'single' },
          { from: 'r2', to: 'c', style: 'single' },
          { from: 'c', to: 'n', style: 'double' },
          { from: 'n', to: 'w', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['r1', 'c'] }, to: { atom: 'n' }, bend: -30, label: '反式 1,2-迁移' },
          { kind: '2e', from: { bond: ['n', 'w'] }, to: { atom: 'w' }, bend: -24, label: 'H₂O 离去' },
        ],
        callouts: [{ x: 260, y: 222, text: '严格遵守立体电子反式（anti-periplanar）迁移选择性！', tone: 'stereo' }],
        caption: '避免游离高能氮正离子：处于 –OH₂⁺ 正后方 180° 反位的基团 R¹ 协同迁移至氮，同时挤出稳定水分子。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：氮鎓离子被水捕获后互变异构为稳定酰胺',
        stageKind: 'intermediate',
        bracketBox: { x: 108, y: 66, w: 204, h: 112, topRight: '+' },
        atoms: [
          { id: 'r2', x: 134, y: 122, label: 'R²' },
          { id: 'c', x: 206, y: 122, label: 'C', charge: '+', accent: 'carbene' },
          { id: 'nr1', x: 284, y: 122, label: 'NR¹' },
          { id: 'h2o', x: 392, y: 122, label: 'H₂O', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'r2', to: 'c', style: 'single' },
          { from: 'c', to: 'nr1', style: 'triple' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'h2o' }, to: { atom: 'c' }, bend: 30, label: '水捕获并互变→酰胺' },
        ],
        callouts: [{ x: 260, y: 222, text: '环己酮肟经 Beckmann 重排即得尼龙-6 单体己内酰胺', tone: 'info' }],
        caption: '线形亚硝鎓/氮杂炔中间体经水进攻及烯醇–酰胺互变异构，最终生成热力学极稳定的酰胺或内酰胺。',
      },
    ],
  },

  // =========================================================================
  // 23. 烯烃 HBr 马氏规则亲电加成
  // =========================================================================
  {
    id: 'alkene_hbr_markovnikov',
    titleZh: '烯烃 HBr 亲电加成（Markovnikov 区域选择性）',
    titleEn: 'Electrophilic Alkene Hydrobromination (Markovnikov)',
    domain: 'organic',
    equationSummary: 'R–CH=CH₂ + H–Br ⟶ [R–CH⁺–CH₃] + Br⁻ ⟶ R–CH(Br)–CH₃',
    electronKindLabel: '2e 碳正离子稳定度控（马氏规则）',
    sourceRef: 'Clayden Ch.19',
    keywords: ['hbr', '马氏规则', 'markovnikov', '亲电加成', '卤化氢'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1（决速步）：C=C π 键质子化生成更稳定的高取代碳正离子',
        stageKind: 'reactants',
        plusSigns: [[274, 122]],
        atoms: [
          { id: 'r', x: 76, y: 122, label: 'R' },
          { id: 'c1', x: 146, y: 122, label: 'CH', accent: 'carbene' },
          { id: 'c2', x: 226, y: 122, label: 'CH₂', accent: 'nucleophile' },
          { id: 'h', x: 326, y: 122, label: 'H' },
          { id: 'br', x: 404, y: 122, label: 'Br', accent: 'leaving' },
        ],
        bonds: [
          { from: 'r', to: 'c1', style: 'single' },
          { from: 'c1', to: 'c2', style: 'double' },
          { from: 'h', to: 'br', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c1', 'c2'] }, to: { atom: 'h' }, bend: -32, label: 'C2 优先加 H⁺' },
          { kind: '2e', from: { bond: ['h', 'br'] }, to: { atom: 'br' }, bend: -22, label: 'Br⁻ 离去' },
        ],
        callouts: [{ x: 260, y: 222, text: '二/三级碳正离子超共轭远稳于一级碳正离子，决定质子优先加在少氢端', tone: 'info' }],
        caption: 'H⁺ 优先加到含氢较多的末端 C2 上，使正电荷落在超共轭最稳定的内侧碳 C1 上。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：Br⁻ 捕获碳正离子生成马氏卤代产物',
        stageKind: 'intermediate',
        bracketBox: { x: 64, y: 68, w: 228, h: 108, topRight: '+' },
        atoms: [
          { id: 'r', x: 98, y: 122, label: 'R' },
          { id: 'c1', x: 174, y: 122, label: 'CH', charge: '+', emptyOrbital: { angleDeg: -90 }, accent: 'carbene' },
          { id: 'c2', x: 256, y: 122, label: 'CH₃' },
          { id: 'br', x: 382, y: 122, label: 'Br', charge: '−', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'r', to: 'c1', style: 'single' },
          { from: 'c1', to: 'c2', style: 'single' },
        ],
        arrows: [
          { kind: '2e', from: { lonePair: 'br' }, to: { atom: 'c1' }, bend: -34, label: '亲核捕获 → Br' },
        ],
        callouts: [{ x: 260, y: 222, text: '若含 ROOR 过氧化物则会改走 1e 自由基反马氏链增长', tone: 'warn' }],
        caption: '溴负离子迅速捕获二次碳正离子，得到专一区域选择性的马氏溴代烷产物。',
      },
    ],
  },

  // =========================================================================
  // 24. 烯烃硼氢化顺式反马氏协同加成
  // =========================================================================
  {
    id: 'hydroboration_syn_addition',
    titleZh: '烯烃硼氢化协同加成（顺式 + 反马氏规则）',
    titleEn: 'Hydroboration Syn Anti-Markovnikov Addition',
    domain: 'organic',
    equationSummary: 'R–CH=CH₂ + BH₃·THF ⟶ R–CH₂–CH₂–BH₂ ⟶(H₂O₂/OH⁻) R–CH₂–CH₂–OH',
    electronKindLabel: '2e 四中心协同过渡态（同面顺式）',
    sourceRef: 'H. C. Brown (Nobel 1979) · Clayden Ch.19',
    keywords: ['硼氢化', 'hydroboration', 'bh3', '9-bbn', '反马氏', 'h2o2'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：C=C π 键配位缺电子 B 并伴随 B–H(δ⁻) 顺式迁移至取代端',
        stageKind: 'transition_state',
        bracketBox: { x: 96, y: 42, w: 328, h: 162, isTs: true, topRight: '‡' },
        atoms: [
          { id: 'r', x: 118, y: 158, label: 'R' },
          { id: 'c1', x: 196, y: 158, label: 'CH', charge: 'δ+' },
          { id: 'c2', x: 304, y: 158, label: 'CH₂', accent: 'nucleophile' },
          { id: 'b', x: 304, y: 84, label: 'BH₂', accent: 'carbene' },
          { id: 'h', x: 196, y: 84, label: 'H', charge: 'δ−', accent: 'nucleophile' },
        ],
        bonds: [
          { from: 'r', to: 'c1', style: 'single' },
          { from: 'c1', to: 'c2', style: 'double' },
          { from: 'b', to: 'h', style: 'single' },
          { from: 'c2', to: 'b', style: 'partial' },
          { from: 'c1', to: 'h', style: 'partial' },
        ],
        arrows: [
          { kind: '2e', from: { bond: ['c1', 'c2'] }, to: { atom: 'b' }, bend: 24, label: 'π 进攻 B 空轨道' },
          { kind: '2e', from: { bond: ['b', 'h'] }, to: { atom: 'c1' }, bend: -24, label: 'H⁻ 同面转移' },
        ],
        callouts: [{ x: 260, y: 222, text: '位阻（B 接末端）+ 电子（δ+ 落在内侧碳）双重一致，彻底无碳正离子重排', tone: 'stereo' }],
        caption: 'BH₃ 含空 2p 轨道，沿烯烃同一侧形成四元环协同过渡态，把硼接在少取代末端、H 接在多取代内侧。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：生成顺式反马氏烷基硼，经 H₂O₂/HO⁻ 构型保持氧化为反马氏醇',
        stageKind: 'product',
        atoms: [
          { id: 'r', x: 116, y: 132, label: 'R' },
          { id: 'c1', x: 198, y: 132, label: 'CH' },
          { id: 'c2', x: 296, y: 132, label: 'CH₂' },
          { id: 'b', x: 296, y: 68, label: 'BH₂ (→ OH)' },
          { id: 'h', x: 198, y: 68, label: 'H' },
        ],
        bonds: [
          { from: 'r', to: 'c1', style: 'single' },
          { from: 'c1', to: 'c2', style: 'single' },
          { from: 'c1', to: 'h', style: 'wedge' },
          { from: 'c2', to: 'b', style: 'wedge' },
        ],
        arrows: [],
        callouts: [{ x: 260, y: 222, text: 'H₂O₂/NaOH 后处理以 100% 构型保持将 C–B 键转化为 C–OH 键', tone: 'stereo' }],
        caption: '最终在双键同一侧（syn）分别引入 H 与 OH，实现净反马氏规则水合且无碳正离子重排。',
      },
    ],
  },

  // =========================================================================
  // 25. 无机金属置换氧化还原：Zn(s) + Cu²⁺ ⟶ Zn²⁺ + Cu(s)
  // =========================================================================
  {
    id: 'inorg_redox_zn_cu',
    titleZh: '无机 · 标准电极电势驱动氧化还原（Zn + Cu²⁺）',
    titleEn: 'Standard Electrode Potential Driven Redox (Daniell Cell)',
    domain: 'inorganic',
    equationSummary: 'Zn(s) + Cu²⁺(aq) ⟶ Zn²⁺(aq) + Cu(s)  (ΔE° = +1.10 V)',
    electronKindLabel: '2e 电极电势差 ΔE° 驱动电子转移',
    sourceRef: 'IUPAC Electrochemistry · ΔG° = -nFΔE°',
    keywords: ['zn', 'cu', '电极电势', 'daniell', '原电池', '金属置换', '无机'],
    steps: [
      {
        stepNumber: 1,
        title: '步骤 1：强还原剂 Zn (E° = -0.76 V) 向 Cu²⁺ (E° = +0.34 V) 转移 2e⁻',
        stageKind: 'reactants',
        plusSigns: [[258, 122]],
        atoms: [
          { id: 'zn', x: 146, y: 122, label: 'Zn(s)', lonePairs: [{ angleDeg: -35 }], accent: 'nucleophile' },
          { id: 'cu2', x: 372, y: 122, label: 'Cu', charge: '2+', emptyOrbital: { angleDeg: 180 }, accent: 'metal' },
        ],
        bonds: [],
        arrows: [
          { kind: '2e', from: { lonePair: 'zn' }, to: { atom: 'cu2' }, bend: -42, label: '2e⁻ (ΔE° = +1.10 V)' },
        ],
        callouts: [{ x: 260, y: 204, text: 'ΔG° = −nFΔE° = −212.3 kJ/mol < 0，自发向右反应并析出紫红色铜单质', tone: 'info' }],
        caption: '高电势差（+1.10 V）驱使 Zn 4s 电子流向 Cu²⁺ 空 d/s 轨道，蓝色 Cu²⁺ 溶液逐渐褪色并析出金属铜。',
      },
      {
        stepNumber: 2,
        title: '步骤 2：生成无色 Zn²⁺ 水合离子与单质 Cu 沉积',
        stageKind: 'product',
        plusSigns: [[258, 122]],
        atoms: [
          { id: 'zn2', x: 146, y: 122, label: 'Zn(aq)', charge: '2+' },
          { id: 'cu0', x: 372, y: 122, label: 'Cu(s) ↓', accent: 'metal' },
        ],
        bonds: [],
        arrows: [],
        callouts: [{ x: 260, y: 204, text: '电子守恒配平 1 : 1，半反应系数按最小公倍数自动平衡', tone: 'stereo' }],
        caption: '氧化还原反应完成：Zn 被氧化进入溶液，Cu²⁺ 被还原析出红色单质铜。',
      },
    ],
  },
];

export function findVisualMechanismById(id?: string | null): MechAtlasEntry | null {
  if (!id) return null;
  return MECHANISM_VISUAL_ATLAS.find((m) => m.id === id) ?? null;
}

export function matchVisualMechanismForEdge(
  reagentsText: string,
  atlasId?: string,
  stepLabel?: string
): MechAtlasEntry | null {
  if (atlasId) {
    const exact = findVisualMechanismById(atlasId);
    if (exact) return exact;
  }
  const haystack = `${reagentsText} ${stepLabel || ''}`.toLowerCase();
  if (!haystack.trim()) return null;
  for (const entry of MECHANISM_VISUAL_ATLAS) {
    if (entry.keywords.some((kw) => haystack.includes(kw.toLowerCase()))) {
      return entry;
    }
  }
  return null;
}
