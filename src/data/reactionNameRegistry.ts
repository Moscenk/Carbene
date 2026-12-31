/**
 * 统一化学反应名称库（Canonical Reaction Name Registry）
 * 所有画布反应边、步骤标签与推演报告标题均必须从本名称库中选择，
 * 禁止输出自由文本、化学方程式、括号备注或“原位生成 XX”等非标准命名。
 */

export const CANONICAL_REACTION_NAMES = [
  // 无机与基础反应
  '化合反应',
  '分解反应',
  '热分解',
  '热脱羧',
  '自发分解',
  '置换反应',
  '复分解反应',
  '复分解沉淀',
  '酸碱中和',
  '质子转移',
  '氧化还原反应',
  '歧化反应',
  '归中反应',
  '水解反应',
  '水合反应',
  '脱水反应',
  '直接卤化',
  '金属卤化',
  '金属氧化',
  '燃烧反应',
  '两性金属溶碱',
  '络合反应',
  '配体交换',
  '电解反应',
  '热力学平衡',
  // 工业与经典人名反应
  'Haber-Bosch 合成氨',
  'Ostwald 氨氧化',
  'Solvay 制碱',
  'Fenton 反应',
  '铝热反应',
  '水煤气变换',
  '氯碱电解',
  'Reimer-Tiemann 反应',
  'Diels-Alder 环加成',
  'Friedel-Crafts 酰基化',
  'Friedel-Crafts 烷基化',
  'Friedel-Crafts 反应',
  'Suzuki-Miyaura 偶联',
  'Heck 偶联',
  'Sonogashira 偶联',
  'Grignard 加成',
  'Wittig 烯化',
  'Aldol 缩合',
  'Claisen 缩合',
  'Fischer 酯化',
  'Williamson 醚合成',
  'Gabriel 合成',
  'Hofmann 重排',
  'Beckmann 重排',
  'Cannizzaro 歧化',
  'Michael 加成',
  'Baeyer-Villiger 氧化',
  'Swern 氧化',
  'Jones 氧化',
  'Clemmensen 还原',
  'Wolff-Kishner 还原',
  'Birch 还原',
  'Sandmeyer 反应',
  'Kolbe-Schmitt 反应',
  'Perkin 反应',
  'Knoevenagel 缩合',
  'Wurtz 偶联',
  // 有机机理标准分类名
  '亲电芳香取代',
  '芳环硝化',
  '芳环磺化',
  '芳环卤代',
  '亲核取代',
  '亲核芳香取代',
  '亲核酰基取代',
  '酰氯胺解',
  '酰氯酯化',
  '酰氯水解',
  '酸酐开环酯化',
  '亚胺缩合',
  '烷基化反应',
  '亲电加成',
  '马氏亲电加成',
  '反马氏加成',
  '亲核加成',
  '自由基取代',
  '自由基加成',
  '消去反应',
  '催化加氢',
  '芳环加氢',
  '羰基还原',
  '醇类氧化',
  '烯烃氧化',
  '酯化反应',
  '皂化反应',
  '缩合反应',
  '重排反应',
  '环加成反应',
  '聚合反应',
  '双水解反应',
  '加成反应',
  '取代反应',
  '卤代反应',
  '偶联反应',
  '化学反应',
] as const;

export type CanonicalReactionName = (typeof CANONICAL_REACTION_NAMES)[number];

export const CANONICAL_REACTION_NAME_SET: ReadonlySet<string> = new Set(CANONICAL_REACTION_NAMES);

const PATTERN_RULES: ReadonlyArray<readonly [RegExp, CanonicalReactionName]> = [
  // 人名与工业命名反应优先
  [/Haber[-–—]?Bosch|合成氨/i, 'Haber-Bosch 合成氨'],
  [/Ostwald|氨催化氧化/i, 'Ostwald 氨氧化'],
  [/Solvay|侯氏制碱/i, 'Solvay 制碱'],
  [/Fenton/i, 'Fenton 反应'],
  [/铝热|Thermite/i, '铝热反应'],
  [/水煤气变换|WGS/i, '水煤气变换'],
  [/氯碱|Chlor[-–—]?alkali/i, '氯碱电解'],
  [/Reimer[-–—]Tiemann/i, 'Reimer-Tiemann 反应'],
  [/Diels[-–—]Alder/i, 'Diels-Alder 环加成'],
  [/Friedel[-–—]Crafts.*酰/i, 'Friedel-Crafts 酰基化'],
  [/Friedel[-–—]Crafts.*烷/i, 'Friedel-Crafts 烷基化'],
  [/Friedel[-–—]Crafts/i, 'Friedel-Crafts 反应'],
  [/Suzuki/i, 'Suzuki-Miyaura 偶联'],
  [/Heck/i, 'Heck 偶联'],
  [/Sonogashira/i, 'Sonogashira 偶联'],
  [/Grignard|格氏/i, 'Grignard 加成'],
  [/Wittig/i, 'Wittig 烯化'],
  [/Aldol|羟醛/i, 'Aldol 缩合'],
  [/Claisen/i, 'Claisen 缩合'],
  [/Fischer.*酯化/i, 'Fischer 酯化'],
  [/Williamson/i, 'Williamson 醚合成'],
  [/Gabriel/i, 'Gabriel 合成'],
  [/Hofmann/i, 'Hofmann 重排'],
  [/Beckmann/i, 'Beckmann 重排'],
  [/Cannizzaro/i, 'Cannizzaro 歧化'],
  [/Michael/i, 'Michael 加成'],
  [/Baeyer[-–—]Villiger/i, 'Baeyer-Villiger 氧化'],
  [/Swern/i, 'Swern 氧化'],
  [/Jones/i, 'Jones 氧化'],
  [/Clemmensen/i, 'Clemmensen 还原'],
  [/Wolff[-–—]Kishner/i, 'Wolff-Kishner 还原'],
  [/Birch/i, 'Birch 还原'],
  [/Sandmeyer/i, 'Sandmeyer 反应'],
  [/Kolbe[-–—]Schmitt/i, 'Kolbe-Schmitt 反应'],
  [/Perkin/i, 'Perkin 反应'],
  [/Knoevenagel/i, 'Knoevenagel 缩合'],
  [/Wurtz/i, 'Wurtz 偶联'],
  // 具体有机机理与转化
  [/酰氯胺解/i, '酰氯胺解'],
  [/酰氯酯化/i, '酰氯酯化'],
  [/酰氯水解/i, '酰氯水解'],
  [/酸酐开环酯化/i, '酸酐开环酯化'],
  [/亚胺缩合/i, '亚胺缩合'],
  [/芳环硝化|混酸硝化|硝化反应/i, '芳环硝化'],
  [/芳环磺化|磺化反应/i, '芳环磺化'],
  [/芳环.*(?:溴代|氯代|卤代|三溴代)/i, '芳环卤代'],
  [/S[eEₑ]Ar|亲电芳香取代|亲电芳环/i, '亲电芳香取代'],
  [/S[nNₙ]Ar|亲核芳香取代/i, '亲核芳香取代'],
  [/S[nNₙ]Ac|亲核酰基取代/i, '亲核酰基取代'],
  [/烷基化/i, '烷基化反应'],
  [/S[nNₙ][12]|亲核取代/i, '亲核取代'],
  [/反马氏/i, '反马氏加成'],
  [/马氏.*亲电加成|马氏加成/i, '马氏亲电加成'],
  [/自由基取代/i, '自由基取代'],
  [/自由基加成/i, '自由基加成'],
  [/亲电加成|氢卤化/i, '亲电加成'],
  [/亲核加成/i, '亲核加成'],
  [/E[12]\b|消去|消除/i, '消去反应'],
  [/芳环加氢/i, '芳环加氢'],
  [/催化加氢|加氢/i, '催化加氢'],
  [/羰基还原/i, '羰基还原'],
  [/醇.*氧化/i, '醇类氧化'],
  [/烯烃.*氧化/i, '烯烃氧化'],
  [/皂化/i, '皂化反应'],
  [/酯化/i, '酯化反应'],
  [/缩合/i, '缩合反应'],
  [/重排/i, '重排反应'],
  [/环加成/i, '环加成反应'],
  [/聚合/i, '聚合反应'],
  // 无机与基础反应
  [/原位生成.*(?:FeBr|FeCl|AlCl|AlBr)|金属.*卤化/i, '金属卤化'],
  [/直接卤化|卤化/i, '直接卤化'],
  [/歧化/i, '歧化反应'],
  [/归中/i, '归中反应'],
  [/热脱羧|脱羧/i, '热脱羧'],
  [/热分解|受热分解/i, '热分解'],
  [/自发分解/i, '自发分解'],
  [/沉淀/i, '复分解沉淀'],
  [/复分解/i, '复分解反应'],
  [/分解/i, '分解反应'],
  [/两性金属溶碱/i, '两性金属溶碱'],
  [/酸碱中和|中和/i, '酸碱中和'],
  [/质子转移/i, '质子转移'],
  [/双水解|相互促进水解/i, '双水解反应'],
  [/水解/i, '水解反应'],
  [/水合/i, '水合反应'],
  [/脱水/i, '脱水反应'],
  [/置换/i, '置换反应'],
  [/燃烧/i, '燃烧反应'],
  [/配体交换/i, '配体交换'],
  [/络合|配位/i, '络合反应'],
  [/电解/i, '电解反应'],
  [/化合(?!物)/i, '化合反应'],
  [/金属氧化/i, '金属氧化'],
  [/热力学平衡|无机平衡/i, '热力学平衡'],
  [/氧化还原|氧化|还原|oxidat|reduct/i, '氧化还原反应'],
  // 英文/通用机理兜底（避免 ML / ADCR 英文标签退化为笼统的「化学反应」）
  [/nucleophilic\s+addition/i, '亲核加成'],
  [/electrophilic\s+addition/i, '亲电加成'],
  [/radical\s+addition/i, '自由基加成'],
  [/nucleophilic\s+substitution/i, '亲核取代'],
  [/electrophilic\s+aromatic/i, '亲电芳香取代'],
  [/radical\s+substitution|Wohl[-–—]?Ziegler/i, '自由基取代'],
  [/brominat|chlorinat|iodinat|fluorinat|halogenat|溴代|氯代|碘代|氟代/i, '卤代反应'],
  [/eliminat/i, '消去反应'],
  [/hydrolys/i, '水解反应'],
  [/esterif/i, '酯化反应'],
  [/condensat/i, '缩合反应'],
  [/rearrang/i, '重排反应'],
  [/cycloaddit/i, '环加成反应'],
  [/coupling|偶联/i, '偶联反应'],
  [/addition|加成/i, '加成反应'],
  [/substitut|取代/i, '取代反应'],
  [/decompos/i, '分解反应'],
  [/neutraliz/i, '酸碱中和'],
  [/precipitat/i, '复分解沉淀'],
  [/proton\s+transfer/i, '质子转移'],
  [/complexat|coordinat/i, '络合反应'],
];

const CLASS_FALLBACK: Readonly<Record<string, CanonicalReactionName>> = {
  ionic_precipitation: '复分解沉淀',
  acid_base: '酸碱中和',
  hydride_quench: '质子转移',
  hydrolysis_halide: '水解反应',
  inorganic_redox_fast: '氧化还原反应',
  aromatic_halogenation: '芳环卤代',
  aromatic_nitration: '芳环硝化',
  aromatic_sulfonation: '芳环磺化',
  carbonyl_reduction: '羰基还原',
  metal_halogenation: '金属卤化',
  thermal_decomposition: '热分解',
  inorganic_gem: '氧化还原反应',
};

/**
 * 严格将任意原始反应描述/类型映射为名称库内的标准反应名称。
 */
export function resolveCanonicalReactionName(
  rawTitle?: string | null,
  reactionClass?: string | null
): CanonicalReactionName {
  const cleaned = (rawTitle ?? '')
    .replace(/^步骤\s*\d+\s*[：:]\s*/, '')
    .trim();

  if (CANONICAL_REACTION_NAME_SET.has(cleaned)) {
    return cleaned as CanonicalReactionName;
  }

  for (const [re, canonical] of PATTERN_RULES) {
    if (re.test(cleaned)) {
      return canonical;
    }
  }

  if (reactionClass && CLASS_FALLBACK[reactionClass]) {
    return CLASS_FALLBACK[reactionClass];
  }

  return '化学反应';
}

/**
 * 生成严格符合规范的步骤标签（单步直接返回标准名；多步返回 `步骤 N：标准名`）。
 */
export function formatCanonicalStepLabel(
  rawTitle?: string | null,
  reactionClass?: string | null,
  stepIndex?: number
): string {
  const name = resolveCanonicalReactionName(rawTitle, reactionClass);
  return typeof stepIndex === 'number' && stepIndex >= 1 ? `步骤 ${stepIndex}：${name}` : name;
}

/**
 * 校验给定标签是否严格来自标准反应名称库（允许 `步骤 N：` 前缀）。
 */
export function isCanonicalReactionStepLabel(label?: string | null): boolean {
  if (!label) return false;
  const base = label.replace(/^步骤\s*\d+\s*[：:]\s*/, '').trim();
  return CANONICAL_REACTION_NAME_SET.has(base);
}
