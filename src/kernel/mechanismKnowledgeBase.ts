/**
 * 化学界经典已知机理知识库（本科有机/无机/物化核心体系，纯离线）
 * 供「反应沙盒」与「机理自动引用引擎」在完成热动力学/前线轨道推演后自动匹配并给出教科书级机理解释。
 */

export interface EnergyStationaryPoint {
  xi: number; // 反应坐标 0.0 -> 1.0
  energyKj: number; // 相对自由能 ΔG (kJ/mol)
  label: string;
  kind: 'reactant' | 'ts' | 'intermediate' | 'product';
}

export interface KnownMechanismEntry {
  id: string;
  nameZh: string;
  nameEn: string;
  category: '取代' | '消除' | '周环' | '加成' | '酰基取代' | '芳环取代' | '酸碱' | '自由基';
  citation: string;
  rateLaw: string;
  stereochemistry: string;
  fmoExplanation: string;
  conditionSummary: string;
  stepsSummary: string[];
  typicalDeltaHKj: number; // 典型活化焓 ΔH‡ (kJ/mol)
  typicalDeltaSJ: number; // 典型活化熵 ΔS‡ (J/(mol·K))
  typicalDeltaGRxnKj: number; // 典型反应自由能 ΔG_rxn (kJ/mol)
  energyProfile: EnergyStationaryPoint[];
}

export const MECHANISM_KNOWLEDGE_BASE: Record<string, KnownMechanismEntry> = {
  sn2: {
    id: 'sn2',
    nameZh: '双分子亲核取代 (Sₙ2)',
    nameEn: 'Bimolecular Nucleophilic Substitution (SN2)',
    category: '取代',
    citation: 'Ingold & Hughes (1935); Clayden《Organic Chemistry》Ch. 15',
    rateLaw: 'v = k [R-X] [Nu⁻]',
    stereochemistry: '背面进攻，手性中心发生 100% 瓦尔登构型翻转 (Walden Inversion)',
    fmoExplanation: '亲核试剂的 HOMO（孤对电子）从 180° 背面进攻 C–X 键的 σ* LUMO，形成五配位三角双锥过渡态 [Nu···C···X]‡。',
    conditionSummary: '伯/甲基卤代烃优先；极性非质子溶剂（DMSO/DMF/丙酮）不溶剂化阴离子亲核试剂，大幅降低 ΔG‡。',
    stepsSummary: [
      '1. 亲核试剂 Nu⁻ 从离去基团 X 的背面（180°）接近亲电碳，孤对电子注入 σ*(C–X) 反键轨道',
      '2. 经过协同五配位平面过渡态，C–Nu 形成与 C–X 断裂同步完成，中心碳发生伞状翻转',
    ],
    typicalDeltaHKj: 76,
    typicalDeltaSJ: -42,
    typicalDeltaGRxnKj: -38,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: '反应物 R–X + Nu⁻', kind: 'reactant' },
      { xi: 0.5, energyKj: 88, label: '过渡态 [Nu···C···X]‡', kind: 'ts' },
      { xi: 1.0, energyKj: -38, label: '产物 Nu–R + X⁻', kind: 'product' },
    ],
  },
  sn1: {
    id: 'sn1',
    nameZh: '单分子亲核取代 (Sₙ1)',
    nameEn: 'Unimolecular Nucleophilic Substitution (SN1)',
    category: '取代',
    citation: 'Ingold (1933); Carey & Sundberg Part A Ch. 4',
    rateLaw: 'v = k [R-X]（决速步与亲核试剂浓度无关）',
    stereochemistry: '经平面 sp² 碳正离子中间体，亲核试剂可从两面进攻，导致外消旋化（伴少量离子对导致的轻微构型翻转）',
    fmoExplanation: 'C–X 异裂生成具空 2p 轨道（极低能量 LUMO）的平面碳正离子，随后被弱亲核试剂/溶剂的 HOMO 快速捕获。',
    conditionSummary: '叔/苄基/烯丙基卤代烃优先；极性质子溶剂（H₂O/EtOH）通过氢键与偶极显著稳定离去基团与碳正离子。',
    stepsSummary: [
      '1. 决速步：C–X 键在极性质子溶剂辅助下异裂，生成平面 sp² 碳正离子中间体 R⁺',
      '2. 快步：亲核试剂 NuH 进攻空 2p 轨道，必要时脱质子得到最终取代产物',
    ],
    typicalDeltaHKj: 86,
    typicalDeltaSJ: +18,
    typicalDeltaGRxnKj: -26,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: '反应物 R–X', kind: 'reactant' },
      { xi: 0.35, energyKj: 82, label: 'TS1 (C–X 异裂)‡', kind: 'ts' },
      { xi: 0.55, energyKj: 42, label: '碳正离子中间体 R⁺', kind: 'intermediate' },
      { xi: 0.78, energyKj: 56, label: 'TS2 (Nu 捕获)‡', kind: 'ts' },
      { xi: 1.0, energyKj: -26, label: '产物 R–Nu', kind: 'product' },
    ],
  },
  e2: {
    id: 'e2',
    nameZh: '双分子 β-消除 (E2)',
    nameEn: 'Bimolecular Elimination (E2)',
    category: '消除',
    citation: 'Zaitsev (1875); Hofmann (1851); Clayden Ch. 17',
    rateLaw: 'v = k [R-X] [Base⁻]',
    stereochemistry: '严格要求 β-H 与离去基团 X 处于反式共平面 (anti-periplanar, 180°) 构象',
    fmoExplanation: '碱的 HOMO 夺取 β-H 的同时，C–H 的 σ 电子与反式共平面的 C–X σ* LUMO 同相重叠，一步协同形成 π 键。',
    conditionSummary: '强碱（尤其是大位阻碱 t-BuO⁻）、高温 Δ（因生成 3 分子使 ΔS‡ 较 Sₙ2 更有利）显著促进 E2。',
    stepsSummary: [
      '1. 强碱夺取与离去基团反式共平面的 β-质子',
      '2. C–H 键电子同步推向 C–C 形成 π 键，并驱离离去基团 X⁻（单步协同）',
    ],
    typicalDeltaHKj: 89,
    typicalDeltaSJ: 12,
    typicalDeltaGRxnKj: -22,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: '反应物 R–X + B⁻', kind: 'reactant' },
      { xi: 0.5, energyKj: 85, label: '反式共平面过渡态‡', kind: 'ts' },
      { xi: 1.0, energyKj: -22, label: '烯烃 + BH + X⁻', kind: 'product' },
    ],
  },
  e1: {
    id: 'e1',
    nameZh: '单分子消除 (E1)',
    nameEn: 'Unimolecular Elimination (E1)',
    category: '消除',
    citation: 'Ingold; March《Advanced Organic Chemistry》Ch. 17',
    rateLaw: 'v = k [R-X]',
    stereochemistry: '非立体专一，优先生成热力学更稳定的多取代 Zaitsev 烯烃（反式为主）',
    fmoExplanation: '与 Sₙ1 共享同一碳正离子中间体；高温下熵增驱动弱碱/溶剂夺取 β-H，使相邻 C–H σ 轨道与空 2p 轨道超共轭转化为 π 键。',
    conditionSummary: '叔卤代烃/叔醇 + 极性质子溶剂 + 加热 Δ；常与 Sₙ1 竞争，升温使 E1 占比上升。',
    stepsSummary: [
      '1. 决速步：离去基团解离生成平面碳正离子 R⁺',
      '2. 快步：溶剂或弱碱夺取 β-质子，生成高取代 Zaitsev 烯烃',
    ],
    typicalDeltaHKj: 92,
    typicalDeltaSJ: +28,
    typicalDeltaGRxnKj: -18,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: '反应物 R–X', kind: 'reactant' },
      { xi: 0.35, energyKj: 84, label: 'TS1 (电离)‡', kind: 'ts' },
      { xi: 0.55, energyKj: 44, label: '碳正离子 R⁺', kind: 'intermediate' },
      { xi: 0.78, energyKj: 62, label: 'TS2 (脱质子)‡', kind: 'ts' },
      { xi: 1.0, energyKj: -18, label: 'Zaitsev 烯烃', kind: 'product' },
    ],
  },
  diels_alder: {
    id: 'diels_alder',
    nameZh: 'Diels–Alder [4+2] 环加成',
    nameEn: 'Diels–Alder [4+2] Cycloaddition',
    category: '周环',
    citation: 'Diels & Alder (1928, 1950 诺贝尔奖); Woodward & Hoffmann (1965)',
    rateLaw: 'v = k [Diene] [Dienophile]',
    stereochemistry: '协同顺式加成 (syn-addition)，保留双烯体与亲双烯体原有顺反构型；动力学优先内型 (endo) 产物',
    fmoExplanation: '热力学条件下（Δ），共轭二烯的 HOMO（ψ₂）与亲双烯体的 LUMO（π*）在两端均同相重叠，满足 [4πs + 2πs] 轨道对称性守恒（Woodward–Hoffmann 允许）。',
    conditionSummary: '加热 Δ 允许（光照 hν 禁阻）；双烯带给电子基 + 亲双烯体带吸电子基可大幅缩小 HOMO–LUMO 能隙加速反应。',
    stepsSummary: [
      '1. 共轭二烯采取 s-cis 构象与亲双烯体以 endo 方式靠近（次级轨道相互作用稳定过渡态）',
      '2. 6 个 π 电子经单步芳香性船式过渡态同步重排，生成 2 根新 σ 键与 1 根新 π 键（六元环己烯骨架）',
    ],
    typicalDeltaHKj: 74,
    typicalDeltaSJ: -135,
    typicalDeltaGRxnKj: -140,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: '共轭二烯 + 亲双烯体', kind: 'reactant' },
      { xi: 0.5, energyKj: 114, label: '6e 芳香性协同过渡态‡', kind: 'ts' },
      { xi: 1.0, energyKj: -140, label: '环己烯加合物', kind: 'product' },
    ],
  },
  photo_2_2: {
    id: 'photo_2_2',
    nameZh: '光化学 [2+2] 环加成',
    nameEn: 'Photochemical [2+2] Cycloaddition',
    category: '周环',
    citation: 'Woodward & Hoffmann《The Conservation of Orbital Symmetry》(1970)',
    rateLaw: 'v = Φ I_abs（光量子产率主导）',
    stereochemistry: '经激发态 [2πs + 2πs] 协同或双自由基路径生成四元环丁烷骨架',
    fmoExplanation: '热条件下两烯烃基态 HOMO–LUMO 端位相反而对称性禁阻；紫外光 hν 将一分子激发至 π*（成为激发态 SOMO/HOMO*），与另一分子基态 LUMO（π*）同相匹配而对称性允许！',
    conditionSummary: '必须紫外光照 hν（热条件 Δ 对称性禁阻）。',
    stepsSummary: [
      '1. 烯烃吸收紫外光子 hν，电子由 π 跃迁至 π* 激发态',
      '2. 激发态 π* 与基态另一烯烃 π* 同相重叠，协同闭环生成环丁烷衍生物',
    ],
    typicalDeltaHKj: 32,
    typicalDeltaSJ: -95,
    typicalDeltaGRxnKj: -72,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: '激发态烯烃* + 烯烃', kind: 'reactant' },
      { xi: 0.5, energyKj: 60, label: '激发态 [2πs+2πs] 过渡态‡', kind: 'ts' },
      { xi: 1.0, energyKj: -72, label: '环丁烷产物', kind: 'product' },
    ],
  },
  se_ar: {
    id: 'se_ar',
    nameZh: '亲电芳香取代 (SₑAr)',
    nameEn: 'Electrophilic Aromatic Substitution (SEAr)',
    category: '芳环取代',
    citation: 'Wheland (1942); Clayden Ch. 21',
    rateLaw: 'v = k [Ar-H] [E⁺]',
    stereochemistry: '芳环平面构型保持；定位效应由给电子基（邻/对位）或吸电子基（间位）决定',
    fmoExplanation: '芳环富电子 π HOMO 进攻强亲电试剂 E⁺ 的空轨道（LUMO），暂时破坏芳香性形成 Wheland σ-络合物，随后快速脱质子恢复 4n+2 芳香稳定化能。',
    conditionSummary: '需强亲电试剂（如 NO₂⁺、Br₂/FeBr₃、RCOCl/AlCl₃）；给电子取代基活化芳环并定向邻/对位。',
    stepsSummary: [
      '1. 决速步：芳环 π 电子进攻亲电试剂 E⁺，生成非芳香性碳正离子中间体（Wheland σ-络合物）',
      '2. 快步：弱碱夺取原位质子，重新恢复 6π 芳香性',
    ],
    typicalDeltaHKj: 78,
    typicalDeltaSJ: -35,
    typicalDeltaGRxnKj: -65,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: 'Ar–H + E⁺', kind: 'reactant' },
      { xi: 0.38, energyKj: 88, label: 'TS1 (破坏芳香性)‡', kind: 'ts' },
      { xi: 0.58, energyKj: 46, label: 'Wheland σ-络合物', kind: 'intermediate' },
      { xi: 0.78, energyKj: 58, label: 'TS2 (脱质子恢复芳香)‡', kind: 'ts' },
      { xi: 1.0, energyKj: -65, label: 'Ar–E + H⁺', kind: 'product' },
    ],
  },
  acyl_sub: {
    id: 'acyl_sub',
    nameZh: '亲核酰基取代（加成-消除）',
    nameEn: 'Nucleophilic Acyl Substitution',
    category: '酰基取代',
    citation: 'Bender (1951); Bürgi–Dunitz (1974, 107° 进攻角)',
    rateLaw: 'v = k [RCOX] [NuH]',
    stereochemistry: '亲核试剂沿 Bürgi–Dunitz 轨迹（约 107°）进攻羰基碳，经 sp³ 四面体中间体后恢复 sp² 平面',
    fmoExplanation: '亲核试剂 HOMO 注入羰基 π*(C=O) LUMO 形成四面体烷氧负离子中间体；随后氧孤对电子回推，驱离 pKₐ 更低的离去基团 X⁻。',
    conditionSummary: '活性顺序：酰氯 > 酸酐 > 酯 ≈ 羧酸 > 酰胺；水解/醇解/氨解均遵循此两步加成-消除机理。',
    stepsSummary: [
      '1. 亲核试剂沿 107° Bürgi–Dunitz 角进攻羰基碳，π 键打开生成四面体中间体',
      '2. 氧负离子孤对电子回推重构 C=O 双键，同时逐出最佳离去基团',
    ],
    typicalDeltaHKj: 64,
    typicalDeltaSJ: -68,
    typicalDeltaGRxnKj: -48,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: 'RCOX + NuH', kind: 'reactant' },
      { xi: 0.35, energyKj: 84, label: 'TS1 (亲核加成)‡', kind: 'ts' },
      { xi: 0.55, energyKj: 32, label: 'sp³ 四面体中间体', kind: 'intermediate' },
      { xi: 0.76, energyKj: 52, label: 'TS2 (消除离去基)‡', kind: 'ts' },
      { xi: 1.0, energyKj: -48, label: 'RCONu + HX', kind: 'product' },
    ],
  },
  carbonyl_add: {
    id: 'carbonyl_add',
    nameZh: '羰基亲核加成（氢负离子 / 格氏试剂）',
    nameEn: 'Nucleophilic Addition to Carbonyls',
    category: '加成',
    citation: 'Grignard (1900, 1912 诺贝尔奖); Bürgi–Dunitz (1974)',
    rateLaw: 'v = k [R₂C=O] [Nu⁻]',
    stereochemistry: '前手性醛/不对称酮生成外消旋醇；α-手性羰基遵循 Felkin–Anh 立体选择模型',
    fmoExplanation: '氢负离子（NaBH₄ / LiAlH₄）或碳负离子（RMgBr）的高能 HOMO 沿 107° 进攻羰基 π*(C=O) LUMO，将 sp² 羰基还原/加成转化为 sp³ 醇盐。',
    conditionSummary: '强氢负离子与格氏试剂须在无水非质子溶剂（THF/乙醚）中进行，后处理酸化得醇。',
    stepsSummary: [
      '1. 亲核试剂沿 107° Bürgi–Dunitz 轨迹进攻羰基碳，形成 sp³ 烷氧负离子中间体',
      '2. 温和酸化后处理质子化得到醇产物',
    ],
    typicalDeltaHKj: 52,
    typicalDeltaSJ: -60,
    typicalDeltaGRxnKj: -74,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: '醛/酮 + Nu⁻', kind: 'reactant' },
      { xi: 0.5, energyKj: 70, label: 'Bürgi–Dunitz 过渡态‡', kind: 'ts' },
      { xi: 1.0, energyKj: -74, label: '醇产物', kind: 'product' },
    ],
  },
  alkene_add: {
    id: 'alkene_add',
    nameZh: '烯烃亲电加成（马氏规则）',
    nameEn: 'Electrophilic Addition to Alkenes (Markovnikov)',
    category: '加成',
    citation: 'Markovnikov (1869); Clayden Ch. 19',
    rateLaw: 'v = k [Alkene] [H-X]',
    stereochemistry: 'HX 加成经碳正离子（非立体专一）；Br₂ 加成经环状溴鎓离子呈严格反式 (anti) 加成',
    fmoExplanation: '烯烃 π HOMO 进攻亲电试剂 σ*(H–X) 或 σ*(Br–Br) LUMO，优先在多取代碳上形成更稳定的碳正离子（超共轭稳定），随后亲核阴离子捕获。',
    conditionSummary: '室温或低温即可发生；极性溶剂促进碳正离子形成。',
    stepsSummary: [
      '1. 烯烃 π 键质子化/亲电进攻，按马氏规则生成取代度更高的碳正离子（或环状溴鎓离子）',
      '2. 卤负离子或水分子进攻碳正离子，生成加成产物',
    ],
    typicalDeltaHKj: 66,
    typicalDeltaSJ: -52,
    typicalDeltaGRxnKj: -56,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: '烯烃 + E–Nu', kind: 'reactant' },
      { xi: 0.36, energyKj: 81, label: 'TS1 (亲电进攻)‡', kind: 'ts' },
      { xi: 0.56, energyKj: 34, label: '马氏碳正离子 / 溴鎓离子', kind: 'intermediate' },
      { xi: 0.78, energyKj: 46, label: 'TS2 (亲核捕获)‡', kind: 'ts' },
      { xi: 1.0, energyKj: -56, label: '饱和加成产物', kind: 'product' },
    ],
  },
  acid_base: {
    id: 'acid_base',
    nameZh: 'Brønsted–Lowry 质子转移（酸碱平衡）',
    nameEn: 'Brønsted–Lowry Proton Transfer',
    category: '酸碱',
    citation: 'Brønsted & Lowry (1923); Evans pKa Table',
    rateLaw: '接近扩散控制（k ≈ 10⁹–10¹⁰ M⁻¹ s⁻¹），远快于绝大多数碳-碳/碳-杂成键反应',
    stereochemistry: '质子沿氢键桥快速转移，无立体构型翻转',
    fmoExplanation: '碱的孤对电子 HOMO 直接注入酸的 σ*(X–H) LUMO，平衡常数由 K_eq = 10^(pKa(BH⁺) - pKa(HA)) 严格决定。',
    conditionSummary: '几乎无活化能垒，在所有反应竞争中优先发生。',
    stepsSummary: [
      '1. 碱的孤对电子与酸性氢形成氢键复合体并瞬时完成质子转移',
      '2. 平衡偏向弱酸与弱碱一侧（ΔpKₐ > 2 即接近定量转化）',
    ],
    typicalDeltaHKj: 18,
    typicalDeltaSJ: -20,
    typicalDeltaGRxnKj: -45,
    energyProfile: [
      { xi: 0.0, energyKj: 0, label: 'HA + B⁻', kind: 'reactant' },
      { xi: 0.5, energyKj: 24, label: '氢键质子转移过渡态‡', kind: 'ts' },
      { xi: 1.0, energyKj: -45, label: 'A⁻ + BH', kind: 'product' },
    ],
  },
};
