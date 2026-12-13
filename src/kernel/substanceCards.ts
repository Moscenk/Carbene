/**
 * 物质「微观卡片」与「宏观卡片」双视图知识引擎
 * - 宏观卡片：实验室真实器皿形态（烧杯/试剂瓶/棕色瓶/广口瓶/气瓶）、颜色、发烟/挥发特性、气味、遇水/空气行为与储存规范
 * - 微观卡片：空间构型、中心杂化、极性/偶极矩、电子结构特征与典型反应位点
 * 对高频经典试剂（如三氯化磷 PCl3、二氯亚砜、溴素、高锰酸钾、五水硫酸铜等）提供精编实验数据，
 * 其余数万条词条依据熔沸点/分类/GHS/SMILES 自动推导，确保全库零空白。
 */

import type { SubstanceEntry } from './substanceEncyclopedia';

export type MacroContainerKind = 'beaker' | 'reagent_bottle' | 'amber_bottle' | 'jar' | 'cylinder';
export type MacroPhysicalState = 'liquid' | 'solid' | 'gas';

export interface MacroCardProfile {
  physicalState: MacroPhysicalState;
  stateLabel: string;
  container: MacroContainerKind;
  fillColor: string;
  accentColor: string;
  fuming: boolean;
  fumeColor?: string;
  sceneCaption: string;
  odor: string;
  airWaterBehavior: string;
  storage: string;
  extraPhysical?: string;
}

export interface MicroCardProfile {
  geometry: string;
  hybridization: string;
  polarity: string;
  electronicFeature: string;
  reactiveSites: string;
}

export interface SubstanceDualCardProfile {
  macro: MacroCardProfile;
  micro: MicroCardProfile;
}

const CURATED_DUAL_CARDS: Record<string, SubstanceDualCardProfile> = {
  // 三氯化磷 PCl3 (CAS 7719-12-2)
  '7719-12-2': {
    macro: {
      physicalState: 'liquid',
      stateLabel: '无色透明发烟液体',
      container: 'beaker',
      fillColor: '#dceeff',
      accentColor: '#93c5fd',
      fuming: true,
      fumeColor: '#e2e8f0',
      sceneCaption: '烧杯中遇湿空气剧烈发白烟的无色透明液体（水解生成 HCl 酸雾）',
      odor: '强烈刺激性、窒息性酸味（类似浓盐酸）',
      airWaterBehavior: '遇水/潮湿空气剧烈放热分解：PCl₃ + 3H₂O → H₃PO₃ + 3HCl↑',
      storage: '充氮干燥密封、阴凉避潮，严禁与水/醇/强氧化剂混放，全程通风橱操作',
      extraPhysical: '折射率 n²⁰D = 1.516；蒸气压 13.3 kPa (21 °C)',
    },
    micro: {
      geometry: '三角锥形（C₃v 对称性，Cl–P–Cl 键角约 100.3°，P–Cl 键长 2.04 Å）',
      hybridization: '中心磷原子 P 呈 sp³ 杂化（含 1 对孤对电子）',
      polarity: '极性分子（偶极矩 μ ≈ 0.78 D）',
      electronicFeature: 'P 原子带部分正电荷且具低能 σ*(P–Cl) 空轨道（强亲电性），同时保留 1 对孤对电子（弱 Lewis 碱性）',
      reactiveSites: 'P–Cl 极性共价键为核心亲核取代位点（与醇生成氯代烃/亚磷酸酯，与羧酸生成酰氯）',
    },
  },
  // 二氯亚砜 SOCl2 (CAS 7719-09-7)
  '7719-09-7': {
    macro: {
      physicalState: 'liquid',
      stateLabel: '无色至淡黄色发烟液体',
      container: 'amber_bottle',
      fillColor: '#fef9c3',
      accentColor: '#fde047',
      fuming: true,
      fumeColor: '#f1f5f9',
      sceneCaption: '棕色试剂瓶中遇湿空气冒刺鼻白烟的无色至淡黄色发烟液体',
      odor: '剧烈呛鼻窒息性 SO₂ / HCl 混合气味',
      airWaterBehavior: '遇水剧烈分解并放热：SOCl₂ + H₂O → SO₂↑ + 2HCl↑（副产物全为气体）',
      storage: '避光干燥密封，防潮防热，必须在通风橱内使用',
      extraPhysical: '折射率 n²⁰D = 1.517；常加催化量 DMF 加速羧酸酰氯化',
    },
    micro: {
      geometry: '三角锥形（Cs 对称性，S=O 约 1.44 Å，S–Cl 约 2.07 Å）',
      hybridization: '中心硫原子 S 为 sp³ 杂化（含 1 对孤对电子）',
      polarity: '极性分子（偶极矩 μ ≈ 1.45 D）',
      electronicFeature: '高电负性 O/Cl 强烈拉电子使 S 呈强亲电中心，易形成氯代亚硫酸酯中间体',
      reactiveSites: 'S–Cl 键与 S=O 键（羧酸→酰氯、醇→氯代烃，SNi 或吡啶辅助 SN2 构型控制）',
    },
  },
  // 溴素 Br2 (CAS 7726-95-6)
  '7726-95-6': {
    macro: {
      physicalState: 'liquid',
      stateLabel: '深红棕色重质发烟液体',
      container: 'amber_bottle',
      fillColor: '#7f1d1d',
      accentColor: '#b91c1c',
      fuming: true,
      fumeColor: '#dc2626',
      sceneCaption: '液封棕色瓶中持续挥发红棕色剧毒浓烟的重质深红棕色液体',
      odor: '极强窒息性刺激臭味（常温唯一液态非金属单质）',
      airWaterBehavior: '极易挥发红棕色蒸气（密度大于空气），微溶于水呈橙黄色溴水',
      storage: '加水液封并置棕色磨口瓶阴凉避光保存，远离有机物与还原剂',
      extraPhysical: '密度高达 3.12 g/cm³；蒸气压 23.3 kPa (20 °C)',
    },
    micro: {
      geometry: '直线形双原子分子（D∞h，Br–Br 键长 2.28 Å）',
      hybridization: '非极性共价单键，大原子半径带来极高电子云极化率',
      polarity: '非极性分子（μ = 0 D），但极易在富电子 π 键旁被诱导极化',
      electronicFeature: '低能 σ*(Br–Br) LUMO 轨道使其兼具强亲电加成与光照均裂自由基溴代能力',
      reactiveSites: 'Br–Br 弱单键（键解离能仅 193 kJ/mol，烯烃反式加成生成溴鎓离子）',
    },
  },
  // 浓硫酸 H2SO4 (CAS 7664-93-9)
  '7664-93-9': {
    macro: {
      physicalState: 'liquid',
      stateLabel: '无色黏稠油状强酸液体',
      container: 'reagent_bottle',
      fillColor: '#e2e8f0',
      accentColor: '#94a3b8',
      fuming: false,
      sceneCaption: '试剂瓶中澄清透明、具强吸湿与脱水性的高密度油状液体',
      odor: '无味（加热或发烟硫酸可释放呛人 SO₃ 白雾）',
      airWaterBehavior: '强烈吸水放热，稀释必须“酸入水、沿壁慢倒并搅拌”，严禁水入酸',
      storage: '耐酸玻璃瓶密封，远离碱类、活泼金属、有机易燃物',
      extraPhysical: '98% 浓硫酸密度 1.84 g/cm³，黏度 26.7 mPa·s (20 °C)',
    },
    micro: {
      geometry: '畸变四面体构型（C₂，两个 S=O 1.42 Å，两个 S–OH 1.57 Å）',
      hybridization: '中心 S 近似 sp³ 四配位，分子间形成密集氢键网络（导致高沸点与高黏度）',
      polarity: '强极性分子（μ ≈ 2.7 D）',
      electronicFeature: '极强 Brønsted 酸（pKa₁ ≈ -3）与热浓态强氧化剂',
      reactiveSites: 'O–H 质子给体位点（质子化/脱水/酯化/磺化核心试剂）',
    },
  },
  // 浓硝酸 HNO3 (CAS 7697-37-2)
  '7697-37-2': {
    macro: {
      physicalState: 'liquid',
      stateLabel: '无色至淡黄色发烟强氧化性液体',
      container: 'amber_bottle',
      fillColor: '#fef3c7',
      accentColor: '#f59e0b',
      fuming: true,
      fumeColor: '#fbbf24',
      sceneCaption: '棕色瓶中见光易分解泛黄、在空气中冒酸雾的发烟氧化性液体',
      odor: '强烈刺鼻窒息性酸味',
      airWaterBehavior: '与水任意混溶；受热或光照分解产生红棕色 NO₂ 气体：4HNO₃ → 4NO₂↑ + O₂↑ + 2H₂O',
      storage: '棕色试剂瓶阴凉避光保存，严禁接触还原剂（如 NaBH₄）与易燃有机物',
      extraPhysical: '68% 共沸浓硝酸沸点 120.5 °C，密度 1.41 g/cm³',
    },
    micro: {
      geometry: '平面构型（N 处于中心，O–N–O 约 130°）',
      hybridization: '中心 N 为 sp² 杂化，形成三中心四电子离域 π 键',
      polarity: '强极性分子（μ ≈ 2.17 D）',
      electronicFeature: '高价 +5 态氮赋予强氧化性，与浓硫酸混酸产生亲电硝酰阳离子 NO₂⁺',
      reactiveSites: 'O–H 强酸位点及亲电硝化/氧化中心 N(+5)',
    },
  },
  // 高锰酸钾 KMnO4 (CAS 7722-64-7)
  '7722-64-7': {
    macro: {
      physicalState: 'solid',
      stateLabel: '深紫黑色金属光泽针状结晶',
      container: 'jar',
      fillColor: '#4c1d95',
      accentColor: '#a855f7',
      fuming: false,
      sceneCaption: '广口瓶中带青铜/紫黑色金属光泽的细长针状结晶，极微量即染深紫红水溶液',
      odor: '无味',
      airWaterBehavior: '溶于水呈鲜艳紫红色强氧化性溶液；遇甘油/浓硫酸/还原剂可剧烈放热起火',
      storage: '棕色或避光密封广口瓶，严格与有机物、硫磺、还原剂隔离存放',
      extraPhysical: '240 °C 以上热分解放出 O₂；水溶解度 6.4 g/100 mL (20 °C)',
    },
    micro: {
      geometry: '正四面体高锰酸根离子 MnO₄⁻（Td，Mn–O 键长 1.63 Å）',
      hybridization: 'd⁰ 构型 Mn(+7)，LMCT（O 2p → Mn 3d）电荷跃迁致强紫红色吸收',
      polarity: '离子晶体（K⁺ / MnO₄⁻），水合能高',
      electronicFeature: '强氧化剂（酸性条件 5e 还原至 Mn²⁺，中性/碱性 3e 至 MnO₂）',
      reactiveSites: 'Mn=O 氧转移位点（烯烃顺式双羟化/氧化断裂、苄位 C–H 氧化为羧酸）',
    },
  },
  // 五水硫酸铜 CuSO4·5H2O (CAS 7758-99-8)
  '7758-99-8': {
    macro: {
      physicalState: 'solid',
      stateLabel: '亮蓝色三斜晶系透明晶体',
      container: 'jar',
      fillColor: '#2563eb',
      accentColor: '#60a5fa',
      fuming: false,
      sceneCaption: '广口瓶中晶莹剔透的天蓝色/亮蓝色晶体（加热失水变白色无水粉末）',
      odor: '无味',
      airWaterBehavior: '干燥空气中缓慢风化失水变浅；溶于水呈天蓝色 [Cu(H₂O)₆]²⁺ 弱酸性溶液',
      storage: '密封干燥保存，避免与强碱或活泼金属接触',
      extraPhysical: '110 °C 失 4 分子水，250 °C 失全部结晶水成白色无水 CuSO₄（检水试剂）',
    },
    micro: {
      geometry: 'Cu²⁺ 呈 Jahn-Teller 轴向拉长八面体配位（d⁹ 构型）',
      hybridization: '4 个赤道面 H₂O + 2 个轴向 SO₄²⁻ 氧配位',
      polarity: '强极性离子配位晶体',
      electronicFeature: 'd–d 跃迁吸收红橙光（~800 nm 尾带）呈现特征天蓝色',
      reactiveSites: '配位不饱和 Cu²⁺ Lewis 酸与氧化还原中心（Click 催化 Cu(II)/抗坏血酸原位还原为 Cu(I)）',
    },
  },
  // 四(三苯基膦)钯 Pd(PPh3)4 (CAS 14221-01-3)
  '14221-01-3': {
    macro: {
      physicalState: 'solid',
      stateLabel: '亮黄色对空气敏感结晶粉末',
      container: 'amber_bottle',
      fillColor: '#eab308',
      accentColor: '#fef08a',
      fuming: false,
      sceneCaption: '充氩棕色瓶中亮黄色结晶粉末（氧化失活后会逐渐变橙棕或灰黑色）',
      odor: '微弱芳膦气味',
      airWaterBehavior: '对氧气和光照敏感，空气中易氧化生成 Pd 黑与三苯基氧膦；需惰性气体保护',
      storage: '充氩/充氮密封，−20 °C 或 2–8 °C 避光冷藏保存（手套箱称量最佳）',
      extraPhysical: '经典 18 电子 Pd(0) 均相催化剂，溶液中解离出活性 14e Pd(PPh₃)₂',
    },
    micro: {
      geometry: '正四面体配位（Td，Pd–P 键长 2.44 Å）',
      hybridization: 'd¹⁰ Pd(0) + 4 个 L-型零级配位 PPh₃（共 18 电子）',
      polarity: '弱极性，易溶于甲苯/THF/DCM，难溶于水与烷烃',
      electronicFeature: '富电子 d¹⁰ 金属中心极易对 Ar–X 键发生氧化加成',
      reactiveSites: '解离配体后的低配位 Pd(0) 中心（Suzuki / Negishi / Stille / Sonogashira 偶联核心）',
    },
  },
  // 二甲基亚砜 DMSO (CAS 67-68-5)
  '67-68-5': {
    macro: {
      physicalState: 'liquid',
      stateLabel: '无色透明强吸湿性高沸点液体',
      container: 'reagent_bottle',
      fillColor: '#e0f2fe',
      accentColor: '#7dd3fc',
      fuming: false,
      sceneCaption: '试剂瓶中无色澄明液体（冬季低于 18.5 °C 会凝结成无色针状冰晶）',
      odor: '纯品近无味，微带大蒜/牡蛎样硫醚气息',
      airWaterBehavior: '极强吸湿性，与水及多数有机溶剂任意混溶；极易穿透皮肤并携带溶质入血',
      storage: '密封防潮（常加 4Å 分子筛干燥），避免接触皮肤和酰氯/强氧化剂',
      extraPhysical: '介电常数 ε = 46.7；凝固点 18.5 °C，沸点 189 °C',
    },
    micro: {
      geometry: '三角锥形亚砜（S=O 键具显著 S⁺–O⁻ 两性离子共振贡献）',
      hybridization: 'S 为 sp³ 杂化（含 1 对孤对电子）',
      polarity: '极强极性非质子溶剂（μ ≈ 3.96 D）',
      electronicFeature: '氧端强配位溶剂化阳离子，裸露阴离子亲核试剂，大幅加速 SN2 反应',
      reactiveSites: '亲核氧原子（Swern 氧化中与草酰氯活化形成二甲基氯锍离子）',
    },
  },
};

function parseTempNum(raw: string): number | null {
  const m = raw.match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/**
 * 为百科中的任意物质生成「宏观卡片 + 微观卡片」双视图信息：
 * 优先命中精编词条，其余条目依据物理常数/分类/SMILES/GHS 智能推导。
 */
export function getSubstanceCardProfiles(entry: SubstanceEntry): SubstanceDualCardProfile {
  const curated = CURATED_DUAL_CARDS[entry.cas.trim()];
  if (curated) return curated;

  const mp = parseTempNum(entry.mpC);
  const bp = parseTempNum(entry.bpC);
  const textAll = `${entry.nameZh} ${entry.nameEn} ${entry.safetyTips} ${entry.ghsHazards.join(' ')}`.toLowerCase();

  let physicalState: MacroPhysicalState = 'solid';
  if (bp !== null && bp < 25) {
    physicalState = 'gas';
  } else if ((mp !== null && mp <= 25) && (bp === null || bp >= 25)) {
    physicalState = 'liquid';
  } else if (entry.category === '常用溶剂') {
    physicalState = 'liquid';
  }

  const isFuming =
    /发烟|遇水剧烈|水解|酸雾|fuming|hcl|socl|pocl|pcl|ticl|bbr3|bf3/.test(textAll) ||
    entry.ghsHazards.some((h) => h.includes('遇水'));
  const isLightSensitive = /避光|光敏|过氧|棕色|卤素|钯|银|碘/.test(textAll);

  let fillColor = physicalState === 'liquid' ? '#dbeafe' : physicalState === 'gas' ? '#e0f2fe' : '#f1f5f9';
  let accentColor = physicalState === 'liquid' ? '#93c5fd' : '#cbd5e1';
  if (/铜|cu/.test(entry.formula.toLowerCase())) {
    fillColor = '#3b82f6';
    accentColor = '#93c5fd';
  } else if (/铁|fe/.test(entry.formula.toLowerCase()) || /钯|pd/.test(entry.formula.toLowerCase())) {
    fillColor = '#eab308';
    accentColor = '#fde047';
  } else if (/碘|i2|高锰酸|mno4/.test(textAll)) {
    fillColor = '#581c87';
    accentColor = '#a855f7';
  } else if (/溴|br2/.test(textAll)) {
    fillColor = '#991b1b';
    accentColor = '#ef4444';
  }

  const container: MacroContainerKind =
    physicalState === 'gas'
      ? 'cylinder'
      : physicalState === 'solid'
        ? isLightSensitive
          ? 'amber_bottle'
          : 'jar'
        : isFuming
          ? 'beaker'
          : isLightSensitive
            ? 'amber_bottle'
            : 'reagent_bottle';

  const stateLabel =
    physicalState === 'gas'
      ? '常温气体 / 压缩气瓶供应'
      : physicalState === 'liquid'
        ? isFuming
          ? '无色/淡色发烟挥发性液体'
          : '无色透明有机/无机液体'
        : entry.category === '催化配体与金属试剂'
          ? '结晶粉末 / 金属配合物固体'
          : '白色或浅色结晶性固体粉末';

  const sceneCaption =
    physicalState === 'gas'
      ? `高压钢瓶中储存的 ${entry.nameZh} 气体（沸点 ${entry.bpC}），通风橱控流使用`
      : physicalState === 'liquid'
        ? isFuming
          ? `烧杯/试剂瓶中易挥发并伴随酸雾的液态 ${entry.nameZh}（沸点 ${entry.bpC}）`
          : `试剂瓶中澄明流动的液态 ${entry.nameZh}（熔点 ${entry.mpC}，沸点 ${entry.bpC}）`
        : `广口瓶中形态稳定的固态 ${entry.nameZh}（熔点 ${entry.mpC}）`;

  const hasAromatic = /[a-z]/.test(entry.smiles.replace(/Cl|Br|Si|Na|Li|Pd|Cu|Fe|Mg|Zn|Al|Sn|Mn|Cr|Ni|Pt|Au|Ag|Ca|Ba|Ti|Zr/g, ''));
  const hasCarbonyl = /C\(=O\)|O=C/.test(entry.smiles);
  const hasHalogen = /F|Cl|Br|I/.test(entry.smiles);
  const hasOHorNH = /O|N/.test(entry.smiles);

  const geometry = hasAromatic
    ? '含平面共轭芳香环骨架（sp² 平面环 + 取代基三维伸展）'
    : hasCarbonyl
      ? '含平面三角形羰基中心（sp² C=O，约 120°）与四面体碳骨架'
      : '以四面体/局部对称共价骨架为主';

  const hybridization = hasAromatic || hasCarbonyl ? '混合 sp² / sp³ 杂化' : '主要为 sp³ 杂化';
  const polarity =
    hasOHorNH || entry.pka
      ? '中等至强极性（具氢键给/受体或显著偶极）'
      : hasHalogen
        ? '弱至中等极性（含极化碳-卤或杂原子-卤键）'
        : '弱极性 / 非极性分子';

  const electronicFeature =
    entry.category === '氧化剂与还原剂'
      ? '具高活性氧化还原前沿轨道（高能 HOMO 供电子或低能 LUMO 受电子）'
      : entry.category === '催化配体与金属试剂'
        ? '具配位活性孤对电子或 d 轨道金属催化中心'
        : hasCarbonyl
          ? '羰基碳具亲电性（低能 π* LUMO），氧原子具孤对电子亲核性'
          : hasAromatic
            ? '离域 π 电子云提供共轭稳定性与芳香亲电/偶联反应位点'
            : '共价键极性分布决定其溶剂化能力与反应选择性';

  const reactiveSites = entry.typicalUses || '按官能团极性与空间位阻参与对应反应';

  return {
    macro: {
      physicalState,
      stateLabel,
      container,
      fillColor,
      accentColor,
      fuming: isFuming,
      fumeColor: '#e2e8f0',
      sceneCaption,
      odor: physicalState === 'liquid' ? '具特征性化学气味，请避免直接嗅闻' : '轻微或无明显气味（操作需防粉尘吸入）',
      airWaterBehavior: entry.solubility,
      storage: entry.safetyTips || '阴凉干燥处密封保存，远离火源与不相容试剂',
      extraPhysical: `密度 ${entry.density}${entry.pka ? `；pKa ${entry.pka}` : ''}`,
    },
    micro: {
      geometry,
      hybridization,
      polarity,
      electronicFeature,
      reactiveSites,
    },
  };
}
