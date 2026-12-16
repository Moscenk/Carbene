/**
 * 反应机理阶段与关键中间体推导引擎（供反应结果卡片与 3D 反应路径动画共享）
 * 根据反应类型/标题及参与反应物与产物名称，自动生成带反应坐标 ξ ∈ [0, 1] 的分步机理阶段，
 * 显式标注过渡态 [TS‡] 与关键反应中间体 [INT]。
 */

export type MechanismArchetype =
  | 'acyl_substitution'
  | 'electrophilic_aromatic'
  | 'nucleophilic_halogenation'
  | 'hydride_quench'
  | 'sn2'
  | 'sn1_e1'
  | 'e2'
  | 'pericyclic'
  | 'carbonyl_addition'
  | 'michael'
  | 'acid_base'
  | 'redox'
  | 'general';

export interface MechanismStageSummary {
  kind: 'reactants' | 'ts' | 'intermediate' | 'product';
  /** 简短徽章标签，如 "反应物" / "TS1‡" / "四面体中间体 [INT]" / "产物" */
  shortLabel: string;
  /** 完整阶段名称 */
  label: string;
  /** 该阶段对应反应坐标 ξ ∈ [0, 1] */
  xi: number;
  /** 关键结构/电子流向与几何演化说明 */
  description: string;
}

export interface MechanismPlan {
  archetype: MechanismArchetype;
  mechanismName: string;
  hasIntermediate: boolean;
  stages: MechanismStageSummary[];
}

export function detectMechanismArchetype(
  reactionHint: string,
  reactionClass?: string
): MechanismArchetype {
  const sig = `${reactionClass ?? ''} ${reactionHint}`.toLowerCase();

  if (/hydride_quench|淬灭|析氢/.test(sig)) {
    return 'hydride_quench';
  }
  if (/halogen_pseudohalide_substitution|亲核卤代|hassner/.test(sig)) {
    return 'nucleophilic_halogenation';
  }
  if (
    /sear|aromatic_sulfon|亲电芳香|亲电磺化|硝化|芳环卤代|亲电卤代|friedel|傅-克|芳环亲电/.test(sig)
  ) {
    return 'electrophilic_aromatic';
  }
  if (
    /acyl|ester|amide|酰氯|酸酐|酯化|酰胺化|皂化|水解|alcoholysis|aminolysis|transester/.test(sig)
  ) {
    return 'acyl_substitution';
  }
  if (/diels|alder|cycloadd|pericyclic|环加成|周环|电环化|\[4\+2\]|\[2\+2\]/.test(sig)) {
    return 'pericyclic';
  }
  if (/michael|1,4-共轭|共轭加成|conjugate_addition/.test(sig)) {
    return 'michael';
  }
  if (/\bsn2\b|sₙ2|双分子亲核取代|williamson|walden/.test(sig)) {
    return 'sn2';
  }
  if (/\bsn1\b|sₙ1|\be1\b|碳正离子|carbocation|单分子/.test(sig)) {
    return 'sn1_e1';
  }
  if (/\be2\b|反式共平面|消除|elimination|脱卤化氢|脱水成烯/.test(sig)) {
    return 'e2';
  }
  if (
    /dibal|nabh4|lialh4|hydride|grignard|carbonyl_add|氢负离子|羰基还原|亲核加成|醛|半缩醛|格氏/.test(
      sig
    )
  ) {
    return 'carbonyl_addition';
  }
  if (/acid_base|中和|质子转移|脱质子|neutraliz/.test(sig)) {
    return 'acid_base';
  }
  if (/redox|氧化|还原|单电子|自由基|set|radical/.test(sig)) {
    return 'redox';
  }
  return 'general';
}

export function buildMechanismPlan(opts: {
  title: string;
  reactionClass?: string;
  reactantNames?: string[];
  productNames?: string[];
}): MechanismPlan {
  const archetype = detectMechanismArchetype(opts.title, opts.reactionClass);
  const rText =
    opts.reactantNames && opts.reactantNames.length > 0
      ? opts.reactantNames.join(' + ')
      : '反应物复合体';
  const pText =
    opts.productNames && opts.productNames.length > 0
      ? opts.productNames.join(' + ')
      : '目标产物与副产物';

  switch (archetype) {
    case 'nucleophilic_halogenation':
      return {
        archetype,
        mechanismName: '杂原子 Sₙ2 亲核卤代（σ* 反键轨道背面进攻）',
        hasIntermediate: false,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '极化预组织',
            label: `偶极-诱导偶极复合物：${rText}`,
            xi: 0.0,
            description: '拟卤素亲核试剂（如 N₃⁻）接近高度可极化的卤素单质 X–X 分子轴，诱导近端卤原子显 δ⁺ 亲电性。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS‡',
            label: '线性 σ* 背面进攻过渡态 [TS‡]',
            xi: 0.48,
            description: '亲核端基氮沿 X–X 键轴 180° 方向向低能 σ* 反键轨道注入电子，N–X 键形成与 X–X 键断裂协同进行。',
          },
          {
            kind: 'product',
            shortLabel: '产物与盐析',
            label: `卤化叠氮与卤化物沉淀：${pText}`,
            xi: 1.0,
            description: '生成高张力卤化叠氮（X–N₃），离去卤离子与碱金属阳离子结合析出难溶盐沉淀，持续拉动平衡右移。',
          },
        ],
      };

    case 'electrophilic_aromatic':
      return {
        archetype,
        mechanismName: '亲电芳香取代 SEAr（Wheland σ-络合物中间体机理）',
        hasIntermediate: true,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物 π-络合',
            label: `π-络合物预组织态：${rText}`,
            xi: 0.0,
            description: '亲电物种沿芳环 π 云法向接近富电子对位/邻位碳中心，苯环保持刚性平面共轭。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS1‡',
            label: '亲电进攻过渡态 [TS1‡]',
            xi: 0.28,
            description: '亲电中心向芳环特定碳原子（邻/对位）垂面进攻，新 C–E σ 键开始形成，芳环其余 π 骨架稳定保持。',
          },
          {
            kind: 'intermediate',
            shortLabel: 'Wheland INT',
            label: 'Wheland 芳鎓离子 σ-络合物 [INT]',
            xi: 0.55,
            description: '受进攻 ipso-碳短暂呈四面体 sp³ 构型并轻微锥化，其余 5 个碳承载离域正电荷；离去基团与副产物协同极化准备脱质子。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: '去质子恢复芳香性 [TS2‡]',
            xi: 0.78,
            description: '碱/离去羟基夺取 ipso-H⁺，C–H 电子对回流重建 6π 芳香环，释放 H₂O（被过量浓硫酸质子化为 H₃O⁺）。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `芳香取代产物：${pText}`,
            xi: 1.0,
            description: '芳环完全恢复平面 6π 芳香共轭，副产物沿反应轴自然脱离。',
          },
        ],
      };

    case 'acyl_substitution':
      return {
        archetype,
        mechanismName: '亲核酰基取代（加成–消除机理）',
        hasIntermediate: true,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `碰撞复合体：${rText}`,
            xi: 0.0,
            description: '亲核试剂与酰基受体的羰基碳处于碰撞预组织构象，孤对电子指向 π* 轨道。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS1‡',
            label: '亲核进攻过渡态 [TS1‡]',
            xi: 0.28,
            description: '亲核原子沿 Bürgi–Dunitz 攻角（~107°）弧线进攻羰基碳，C=O π 键极化拉长，原离去键尚未断裂。',
          },
          {
            kind: 'intermediate',
            shortLabel: '四面体 INT',
            label: '四面体氧负离子中间体 [INT]',
            xi: 0.54,
            description: '羰基碳由平面 sp² 锥化为四面体 sp³ 构型，形成短暂可辨识的四面体加合物（氧负离子/两性离子中间体）。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: '离去基消除过渡态 [TS2‡]',
            xi: 0.78,
            description: '氧负离子孤对电子回推重建 C=O 双键，同时离去基团沿反键轨道脱离并完成质子转移。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `完整产物：${pText}`,
            xi: 1.0,
            description: '羰基重新恢复平面 sp² 构型，主产物与离去副产物在 3D 空间自然分离。',
          },
        ],
      };

    case 'sn2':
      return {
        archetype,
        mechanismName: 'Sₙ2 协同双分子亲核取代（构型翻转）',
        hasIntermediate: false,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `背面预组织复合体：${rText}`,
            xi: 0.0,
            description: '亲核试剂位于 C–X 离去键 180° 背面方向，对准 σ* 反键轨道准备协同进攻。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS‡',
            label: '五配位三角双锥过渡态 [TS‡]',
            xi: 0.5,
            description: '无独立中间体：成键与断键同步进行，中心碳呈平面三角双锥，三个取代基展平完成 Walden 伞状翻转。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `翻转产物与离去基：${pText}`,
            xi: 1.0,
            description: '新键完全形成，构型发生 100% 翻转，离去基团沿反方向彻底脱离进入溶剂壳。',
          },
        ],
      };

    case 'sn1_e1':
      return {
        archetype,
        mechanismName: '单分子解离（碳正离子中间体机理）',
        hasIntermediate: true,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `底物极化态：${rText}`,
            xi: 0.0,
            description: '极性溶剂稳定 C–X 键偶极，离去基团准备异裂脱离。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS1‡',
            label: '异裂解离过渡态 [TS1‡]',
            xi: 0.28,
            description: '决速步：C–X 键率先拉长异裂，离去基团带走成键电子对。',
          },
          {
            kind: 'intermediate',
            shortLabel: '碳正离子 INT',
            label: '平面 sp² 碳正离子中间体 [INT]',
            xi: 0.55,
            description: '中心碳重杂化为平面三角形 sp² 碳正离子，空 p 轨道暴露于两侧，可从双面接受亲核捕获或去质子化。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: '快速捕获 / 去质子过渡态 [TS2‡]',
            xi: 0.78,
            description: '亲核试剂迅速进攻空 p 轨道（或碱攫取 β-H 重建 π 键），能垒显著低于第一步。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `完整产物：${pText}`,
            xi: 1.0,
            description: '产物与离去副产物稳定分离。',
          },
        ],
      };

    case 'e2':
      return {
        archetype,
        mechanismName: 'E2 协同反式共平面消除',
        hasIntermediate: false,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `反式共平面构象：${rText}`,
            xi: 0.0,
            description: 'β-C–H 与 α-C–X 呈 180° 反式共平面排列，碱接近 β-氢原子。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS‡',
            label: '协同消除过渡态 [TS‡]',
            xi: 0.5,
            description: '无中间体：碱攫取 β-H、C=C π 键形成与 α-离去基脱离三者协同同步发生。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `烯烃与副产物：${pText}`,
            xi: 1.0,
            description: '双键平面化定型，共轭酸与离去基团完全脱离。',
          },
        ],
      };

    case 'pericyclic':
      return {
        archetype,
        mechanismName: '协同周环反应（Woodward–Hoffmann 轨道对称性允许）',
        hasIntermediate: false,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `双烯/亲双烯叠合态：${rText}`,
            xi: 0.0,
            description: '组分以 s-cis 构象面对面平行接近，HOMO/LUMO 末端相位同号重叠。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS‡',
            label: '环状协同过渡态 [TS‡]',
            xi: 0.5,
            description: '无自由基/离子中间体：两条新 σ 键同步形成，π 电子在环状过渡态内发生芳香性重排。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `环加成产物：${pText}`,
            xi: 1.0,
            description: '六元/四元新环闭合，末端碳由 sp² 转为 sp³ 立体中心。',
          },
        ],
      };

    case 'hydride_quench':
      return {
        archetype,
        mechanismName: '强氢负离子质子淬灭析氢（极性酸碱反应）',
        hasIntermediate: false,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `质子酸–氢负离子接触态：${rText}`,
            xi: 0.0,
            description: '强氢负离子（Al–H / M–H）与活泼酸性 O–H 质子快速接近，受强静电/轨道协同驱动极化。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS‡',
            label: 'M–H···H–O 氢负离子攫质子过渡态 [TS‡]',
            xi: 0.5,
            description: '无羰基四面体中间体：氢负离子直接夺取活泼酸性 O–H 质子形成 H–H 键并瞬间剧烈析出 H₂ 气体；若底物含弱 O–O 过氧键且还原剂过量，随后将触发放热过氧键断裂与深度还原。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `去质子化金属盐与氢气：${pText}`,
            xi: 1.0,
            description: '生成去质子化金属盐与 H₂↑ 气体逸出，体系伴随剧烈放热。',
          },
        ],
      };

    case 'carbonyl_addition':
      return {
        archetype,
        mechanismName: '羰基亲核加成 / 氢负离子还原（两步加合–质子化）',
        hasIntermediate: true,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `Lewis 酸配位复合体：${rText}`,
            xi: 0.0,
            description: '亲核/金属氢化物试剂向羰基氧配位活化 C=O，降低 LUMO 能级。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS1‡',
            label: '亲核/氢负离子转移过渡态 [TS1‡]',
            xi: 0.3,
            description: '氢负离子或碳亲核中心沿 Bürgi–Dunitz 攻角（~107°）弧线转移至羰基碳。',
          },
          {
            kind: 'intermediate',
            shortLabel: '烷氧中间体 INT',
            label: '四面体烷氧金属/半缩醛中间体 [INT]',
            xi: 0.58,
            description: '羰基碳变为四面体 sp³ 中心，形成稳定的四面体烷氧阴离子/铝氧配合物中间体，低温下可滞留防过还原。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: '质子化 / 后处理解离 [TS2‡]',
            xi: 0.8,
            description: '后处理质子化或配体解离，释放目标醇/醛产物与无机副产物。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `完整产物：${pText}`,
            xi: 1.0,
            description: '目标产物与金属/离去副产物完全分离。',
          },
        ],
      };

    case 'michael':
      return {
        archetype,
        mechanismName: 'Michael 1,4-共轭加成（烯醇负离子中间体机理）',
        hasIntermediate: true,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `软亲核–共轭受体复合体：${rText}`,
            xi: 0.0,
            description: '软亲核试剂受前线轨道控制对准 α,β-不饱和受体的 β-碳（LUMO 最大系数位点）。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS1‡',
            label: 'β-碳亲核进攻过渡态 [TS1‡]',
            xi: 0.3,
            description: '亲核试剂沿弧线进攻 β-碳，C=C π 电子向 α-碳及羰基氧共轭转移。',
          },
          {
            kind: 'intermediate',
            shortLabel: '烯醇负离子 INT',
            label: '共轭烯醇负离子中间体 [INT]',
            xi: 0.56,
            description: '负电荷离域于 α-碳与羰基氧之间形成稳定的烯醇负离子中间体。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: 'α-位质子化过渡态 [TS2‡]',
            xi: 0.8,
            description: '烯醇负离子在 α-碳质子化（酮–烯醇互变）恢复稳定羰基。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `1,4-加成产物：${pText}`,
            xi: 1.0,
            description: '完成 1,4-共轭加成并释放稳定产物。',
          },
        ],
      };

    case 'acid_base':
      return {
        archetype,
        mechanismName: '质子转移（酸碱中和）',
        hasIntermediate: false,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `氢键预组织复合体：${rText}`,
            xi: 0.0,
            description: '碱孤对电子与酸性 H–A 形成线性氢键复合物。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS‡',
            label: '低能垒质子桥过渡态 [TS‡]',
            xi: 0.5,
            description: '质子沿氢键轴线快速迁移（A···H···B），能垒极低、近扩散控制。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `共轭酸碱对：${pText}`,
            xi: 1.0,
            description: '质子转移完成，生成共轭酸与共轭碱离子对/分子。',
          },
        ],
      };

    case 'redox':
      return {
        archetype,
        mechanismName: '电子转移 / 氧化还原偶联',
        hasIntermediate: true,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `氧化剂–还原剂接触对：${rText}`,
            xi: 0.0,
            description: '电子供体与受体在溶剂笼内接近，准备内球或外球电子转移。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS1‡',
            label: '单电子转移 / 氢原子抽提 [TS1‡]',
            xi: 0.3,
            description: '前沿轨道重叠触发电子/氢原子转移，旧键开始削弱。',
          },
          {
            kind: 'intermediate',
            shortLabel: '自由基/离子对 INT',
            label: '自由基离子对 / 高价中间体 [INT]',
            xi: 0.56,
            description: '形成短暂的开壳层自由基或电荷分离离子对中间体，随后发生偶联或消去。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: '成键重组过渡态 [TS2‡]',
            xi: 0.8,
            description: '中间体经二次电子转移或质子脱除转化为闭壳层稳定结构。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `氧化还原产物：${pText}`,
            xi: 1.0,
            description: '氧化态与还原态产物彻底分离并弛豫至平衡构象。',
          },
        ],
      };

    default:
      return {
        archetype: 'general',
        mechanismName: '极性成键–断键基元路径',
        hasIntermediate: true,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `反应物预组织态：${rText}`,
            xi: 0.0,
            description: '全部反应物在 3D 空间沿前线轨道活性位点面对面预组织。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS1‡',
            label: '亲核/亲电接触过渡态 [TS1‡]',
            xi: 0.3,
            description: '新键原子沿非直线避碰弧线逼近成键区，旧键开始极化伸长。',
          },
          {
            kind: 'intermediate',
            shortLabel: '加合中间体 INT',
            label: '关键重组中间体 [INT]',
            xi: 0.56,
            description: '新键初步建立而离去片段尚未完全脱离的短暂重组态，决定区域与立体选择性。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: '离去与弛豫过渡态 [TS2‡]',
            xi: 0.8,
            description: '待断键彻底解离，伴随质子/离去基团迁移至副产物。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `完整产物：${pText}`,
            xi: 1.0,
            description: '全部产物与副产物到达最终平衡构象并自然分离。',
          },
        ],
      };
  }
}
