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
