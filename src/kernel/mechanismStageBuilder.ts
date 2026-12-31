/**
 * 反应机理阶段与关键中间体推导引擎（供反应结果卡片与 3D 反应路径动画共享）
 * 根据反应类型/标题及参与反应物与产物名称，自动生成带反应坐标 ξ ∈ [0, 1] 的分步机理阶段，
 * 显式标注过渡态 [TS‡] 与关键反应中间体 [INT]。
 */

import { computeSummary } from './localKernel';
import type { ChemGraph } from './types';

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

export interface ReactionIntermediateBlueprint {
  /** 中间体名称，如 "Wheland σ-络合物" */
  title: string;
  /** 英文系统学名/IUPAC 名称（用于卡片副标题，与反应物/产物命名规范一致） */
  iupacEn?: string;
  /** 简短角色标签，如 "核心中间体 [INT]" */
  role: string;
  /** 分子式（带电荷） */
  formula: string;
  /** 反应坐标位置 ξ */
  xi: number;
  /** 关键结构/电子效应说明 */
  description: string;
  /** 2D 可渲染分子图 */
  graph: ChemGraph;
  /** 可选配对反离子（如 [BrFeCl₃]⁻） */
  counterionTitle?: string;
  counterionIupacEn?: string;
  counterionFormula?: string;
  counterionGraph?: ChemGraph;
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

  if (/hydride_quench|质子淬灭|析氢/.test(sig)) {
    return 'hydride_quench';
  }
  if (/halogen_pseudohalide_substitution|亲核卤代|hassner/.test(sig)) {
    return 'nucleophilic_halogenation';
  }
  if (
    /sear|snar|芳香亲核取代|aromatic_sulfon|亲电芳香|亲电磺化|硝化|芳环卤代|亲电卤代|friedel|傅-克|芳环亲电/.test(sig)
  ) {
    return 'electrophilic_aromatic';
  }
  if (/diels|alder|cycloadd|pericyclic|环加成|周环|电环化|\[4\+2\]|\[2\+2\]|prilezhaev|环氧化|硼氢化(?!钠)|hydroboration|二羟基化|wittig/.test(sig)) {
    return 'pericyclic';
  }
  if (/michael|1,4-共轭|共轭加成|conjugate_addition/.test(sig)) {
    return 'michael';
  }
  if (/\bsn2\b|sₙ2|双分子亲核取代|williamson|walden/.test(sig)) {
    return 'sn2';
  }
  if (/\bsn1\b|sₙ1|\be1\b|碳正离子|carbocation|单分子|溶剂解|醇酸催化分子内脱水/.test(sig)) {
    return 'sn1_e1';
  }
  if (
    /dibal|nabh4|lialh4|hydride|grignard|carbonyl_add|氢负离子|羰基还原|酯还原|硼氢化钠|四氢铝锂|亲核加成|半缩醛|格氏|aldol|羟醛|烯胺|缩酮|缩醛/.test(
      sig
    )
  ) {
    return 'carbonyl_addition';
  }
  if (
    /acyl|ester|amide|酰氯|酸酐|酯化|酰胺化|皂化|水解|alcoholysis|aminolysis|transester|claisen|酯缩合|baeyer|拜耳/.test(sig)
  ) {
    return 'acyl_substitution';
  }
  if (/\be2\b|反式共平面|消除|elimination|脱卤化氢|脱水成烯/.test(sig)) {
    return 'e2';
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
  catalystNames?: string[];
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
  const catText =
    opts.catalystNames && opts.catalystNames.length > 0
      ? opts.catalystNames.join(' / ')
      : '';
  const allCtx = `${opts.title} ${opts.reactionClass ?? ''} ${rText} ${pText} ${catText}`.toLowerCase();

  switch (archetype) {
    case 'nucleophilic_halogenation': {
      const isAzide = /n3|叠氮|azide|hassner/.test(allCtx);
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
            description: isAzide
              ? '拟卤素亲核试剂（N₃⁻）接近高度可极化的卤素单质 X–X 分子轴，诱导近端卤原子显 δ⁺ 亲电性。'
              : '亲核试剂接近高度可极化的卤素单质 X–X 分子轴，诱导近端卤原子显 δ⁺ 亲电性。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS‡',
            label: '线性 σ* 背面进攻过渡态 [TS‡]',
            xi: 0.48,
            description: isAzide
              ? '亲核端基氮沿 X–X 键轴 180° 方向向低能 σ* 反键轨道注入电子，N–X 键形成与 X–X 键断裂协同进行。'
              : '亲核原子沿 X–X 键轴 180° 方向向低能 σ* 反键轨道注入电子，新键形成与 X–X 键断裂协同进行。',
          },
          {
            kind: 'product',
            shortLabel: isAzide ? '产物与盐析' : '产物',
            label: isAzide ? `卤化叠氮与卤化物沉淀：${pText}` : `亲核卤代产物：${pText}`,
            xi: 1.0,
            description: isAzide
              ? '生成高张力卤化叠氮（X–N₃），离去卤离子与碱金属阳离子结合析出难溶盐沉淀，持续拉动平衡右移。'
              : '新卤代键完全形成，离去卤负离子与抗衡离子结合并脱离反应中心。',
          },
        ],
      };
    }

    case 'electrophilic_aromatic': {
      const isBromination = /溴|br2|brom/i.test(allCtx) && !/硝化|磺化/.test(allCtx);
      const isChlorination = /氯|cl2|chlor/i.test(allCtx) && !isBromination && !/硝化|磺化/.test(allCtx);
      const isNitration = /硝化|hno3|硝酸|nitrat/i.test(allCtx);
      const isSulfonation = /磺化|h2so4|浓硫酸|sulfon/i.test(allCtx);
      const isFriedel = /傅-克|friedel|烷基化|酰基化/i.test(allCtx);

      if (isBromination || isChlorination) {
        const halSym = isChlorination ? 'Cl' : 'Br';
        const hx = isChlorination ? 'HCl' : 'HBr';
        const hasFeCl3 = /fecl3|三氯化铁/i.test(allCtx);
        const hasFeBr3 = /febr3|三溴化铁/i.test(allCtx);
        const hasAlCl3 = /alcl3|三氯化铝/i.test(allCtx);
        const hasLewis = hasFeCl3 || hasFeBr3 || hasAlCl3 || /lewis|路易斯|铁|zncl2|催化/i.test(allCtx);
        const lewisLabel = hasFeBr3
          ? 'FeBr₃'
          : hasFeCl3
            ? 'FeCl₃'
            : hasAlCl3
              ? 'AlCl₃'
              : catText || 'FeX₃';
        const counterion = hasFeBr3
          ? `[${halSym}FeBr₃]⁻`
          : hasFeCl3
            ? `[${halSym}FeCl₃]⁻`
            : hasAlCl3
              ? `[${halSym}AlCl₃]⁻`
              : `[${halSym}FeX₃]⁻`;

        return {
          archetype,
          mechanismName: `亲电芳香${isChlorination ? '氯' : '溴'}代 SEAr（Wheland σ-络合物中间体机理）`,
          hasIntermediate: true,
          stages: [
            {
              kind: 'reactants',
              shortLabel: '极化配位',
              label: `极化 π-络合物预组织态：${rText}`,
              xi: 0.0,
              description: hasLewis
                ? `路易斯酸 ${lewisLabel} 与 ${halSym}₂ 配位形成极化配合物 ${halSym}δ⁺–${halSym}δ⁻–${lewisLabel}（而非游离 ${halSym}⁺），沿芳环 π 云法向逼近。`
                : `富电子活化芳环的 π 电子云诱导极化 ${halSym}–${halSym} 键，端基亲电 ${halSym}δ⁺ 沿环面法向接近。`,
            },
            {
              kind: 'ts',
              shortLabel: 'TS1‡',
              label: '亲电进攻与卤-卤键裂解 [TS1‡]',
              xi: 0.28,
              description: hasLewis
                ? `芳环 π 电子直接进攻极化配合物 ${halSym}δ⁺–${halSym}δ⁻–${lewisLabel} 的端基亲电 ${halSym}，新 C–${halSym} σ 键开始形成，同时 ${halSym}–${halSym} 键异裂拉长。`
                : `芳环 π 电子向近端 ${halSym}δ⁺ 发起亲电进攻，C–${halSym} σ 键开始形成，同时 ${halSym}–${halSym} 键异裂。`,
            },
            {
              kind: 'intermediate',
              shortLabel: 'Wheland INT',
              label: `Wheland 芳鎓离子 σ-络合物 [INT]`,
              xi: 0.55,
              description: hasLewis
                ? `${halSym}–${halSym} 键已完全断裂，受进攻 ipso-碳转为四面体 sp³ 构型（同时连接 H 与 ${halSym}），其余 5 个环碳离域承载正电荷，与离去配阴离子 ${counterion} 形成紧密离子对。`
                : `${halSym}–${halSym} 键已完全断裂，受进攻 ipso-碳转为四面体 sp³ 构型（同时连接 H 与 ${halSym}），其余 5 个环碳离域承载正电荷，与离去 ${halSym}⁻ 形成离子对。`,
            },
            {
              kind: 'ts',
              shortLabel: 'TS2‡',
              label: '去质子恢复芳香性 [TS2‡]',
              xi: 0.78,
              description: hasLewis
                ? `配阴离子 ${counterion} 夺取 ipso-H⁺，C–H 电子对回流重建 6π 芳香环，释放 ${hx} 并再生路易斯酸催化剂 ${lewisLabel}。`
                : `离去 ${halSym}⁻ 夺取 ipso-H⁺，C–H 电子对回流重建 6π 芳香环并释放 ${hx}。`,
            },
            {
              kind: 'product',
              shortLabel: '产物',
              label: `芳香取代产物：${pText}`,
              xi: 1.0,
              description: hasLewis
                ? `芳环完全恢复平面 6π 芳香共轭，副产物 ${hx} 逸出，催化剂 ${lewisLabel} 完整再生。`
                : `芳环完全恢复平面 6π 芳香共轭，副产物 ${hx} 自然脱离。`,
            },
          ],
        };
      }

      if (isNitration) {
        return {
          archetype,
          mechanismName: '亲电芳香硝化 SEAr（Wheland σ-络合物中间体机理）',
          hasIntermediate: true,
          stages: [
            {
              kind: 'reactants',
              shortLabel: '反应物 π-络合',
              label: `π-络合物预组织态：${rText}`,
              xi: 0.0,
              description: '混酸体系原位生成线性强亲电硝鎓离子 NO₂⁺，沿芳环 π 云法向接近富电子碳中心。',
            },
            {
              kind: 'ts',
              shortLabel: 'TS1‡',
              label: '亲电进攻过渡态 [TS1‡]',
              xi: 0.28,
              description: '芳环 π 电子进攻 NO₂⁺ 的中心氮原子，新 C–N σ 键开始形成，环平面共轭暂时受扰。',
            },
            {
              kind: 'intermediate',
              shortLabel: 'Wheland INT',
              label: 'Wheland 芳鎓离子 σ-络合物 [INT]',
              xi: 0.55,
              description: '受进攻 ipso-碳呈四面体 sp³ 构型（同时连接 H 与 –NO₂），其余 5 个环碳离域承载正电荷。',
            },
            {
              kind: 'ts',
              shortLabel: 'TS2‡',
              label: '去质子恢复芳香性 [TS2‡]',
              xi: 0.78,
              description: '共轭碱 HSO₄⁻（或 H₂O）夺取 ipso-H⁺，C–H 电子对回流重建 6π 芳香环，再生酸催化剂。',
            },
            {
              kind: 'product',
              shortLabel: '产物',
              label: `芳香硝化产物：${pText}`,
              xi: 1.0,
              description: '芳环完全恢复平面 6π 芳香共轭，释放副产物 H₂O。',
            },
          ],
        };
      }

      if (isFriedel) {
        return {
          archetype,
          mechanismName: '傅-克亲电芳香取代 SEAr（Wheland σ-络合物中间体机理）',
          hasIntermediate: true,
          stages: [
            {
              kind: 'reactants',
              shortLabel: '路易斯酸活化',
              label: `亲电配合物预组织态：${rText}`,
              xi: 0.0,
              description: '路易斯酸（如 AlCl₃）活化卤代烃/酰氯生成碳正离子、酰基正离子或强极化配合物，沿芳环 π 面逼近。',
            },
            {
              kind: 'ts',
              shortLabel: 'TS1‡',
              label: 'C–C 亲电进攻过渡态 [TS1‡]',
              xi: 0.28,
              description: '芳环 π 电子进攻亲电碳中心，新 C–C σ 键开始形成。',
            },
            {
              kind: 'intermediate',
              shortLabel: 'Wheland INT',
              label: 'Wheland 芳鎓离子 σ-络合物 [INT]',
              xi: 0.55,
              description: '受进攻 ipso-碳转为 sp³ 构型，其余 5 个环碳离域承载正电荷，与 [AlCl₄]⁻ 构成离子对。',
            },
            {
              kind: 'ts',
              shortLabel: 'TS2‡',
              label: '去质子恢复芳香性 [TS2‡]',
              xi: 0.78,
              description: '[AlCl₄]⁻ 夺取 ipso-H⁺，C–H 电子对回流重建 6π 芳香环，释放 HCl 并再生路易斯酸。',
            },
            {
              kind: 'product',
              shortLabel: '产物',
              label: `芳香取代产物：${pText}`,
              xi: 1.0,
              description: '芳环恢复 6π 芳香共轭，释放 HCl。',
            },
          ],
        };
      }

      return {
        archetype,
        mechanismName: isSulfonation
          ? '亲电芳香磺化 SEAr（Wheland σ-络合物中间体机理）'
          : '亲电芳香取代 SEAr（Wheland σ-络合物中间体机理）',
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
            description: '受进攻 ipso-碳短暂呈四面体 sp³ 构型并轻微锥化，其余 5 个碳承载离域正电荷；反离子协同极化准备脱质子。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: '去质子恢复芳香性 [TS2‡]',
            xi: 0.78,
            description: isSulfonation
              ? '共轭碱 HSO₄⁻ 夺取 ipso-H⁺，C–H 电子对回流重建 6π 芳香环，释放 H₂O（被过量浓硫酸质子化为 H₃O⁺）。'
              : '体系中的共轭碱/配阴离子夺取 ipso-H⁺，C–H 电子对回流重建 6π 芳香环并释放相应质子副产物。',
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
    }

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

    case 'hydride_quench': {
      const hasPeroxide = /过氧|mcpba|perox|h2o2|双氧水/i.test(allCtx);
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
            description: '强氢负离子（Al–H / M–H）与活泼酸性 O–H/N–H 质子快速接近，受强静电/轨道协同驱动极化。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS‡',
            label: 'M–H···H–O 氢负离子攫质子过渡态 [TS‡]',
            xi: 0.5,
            description: hasPeroxide
              ? '无羰基四面体中间体：氢负离子直接夺取活泼酸性 O–H 质子形成 H–H 键并剧烈析出 H₂ 气体；若还原剂过量，随后还将触发放热 O–O 过氧键断裂与深度还原。'
              : '无羰基四面体中间体：氢负离子直接夺取活泼酸性质子形成 H–H 键并瞬间剧烈析出 H₂ 气体。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `去质子化金属盐与氢气：${pText}`,
            xi: 1.0,
            description: '生成去质子化金属盐与 H₂ 气体逸出，体系伴随剧烈放热。',
          },
        ],
      };
    }

    case 'carbonyl_addition': {
      const isDibal = /dibal|二异丁基氢化铝/i.test(allCtx);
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
            label: isDibal ? '四面体铝氧配合物中间体 [INT]' : '四面体烷氧阴离子 / 半缩醛中间体 [INT]',
            xi: 0.58,
            description: isDibal
              ? '羰基碳变为四面体 sp³ 中心，形成稳定的四面体铝氧配合物中间体，低温（-78 °C）下可滞留防过还原。'
              : '羰基碳变为四面体 sp³ 中心，形成四面体烷氧阴离子/加合中间体。',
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
    }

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

    default: {
      const hasHalogenSEAr =
        /(?:br2|cl2|液溴|溴素|氯气)/i.test(allCtx) && /(?:苯|芳环|甲苯|苯酚|苯胺|arene|benzene)/i.test(allCtx);
      const isHetCat =
        /(?:mno2|二氧化锰|fe|铁|pd|pt|ni|催化|合成氨|haber|h2o2|过氧化氢|kclo3|氯酸钾)/i.test(allCtx);
      const isThermalDecomp = /(?:分解|煅烧|热解|caco3|kclo3|nh4cl|decomp)/i.test(allCtx);

      if (hasHalogenSEAr) {
        const isCl = /cl2|氯气|氯代/i.test(allCtx);
        const hal = isCl ? 'Cl' : 'Br';
        const catLabel = /fecl3|三氯化铁/i.test(allCtx)
          ? 'FeCl₃'
          : /febr3|三溴化铁/i.test(allCtx)
            ? 'FeBr₃'
            : /alcl3|三氯化铝/i.test(allCtx)
              ? 'AlCl₃'
              : 'Lewis 酸催化剂';
        return {
          archetype: 'electrophilic_aromatic',
          mechanismName: `亲电芳香${isCl ? '氯' : '溴'}代机理 (SEAr · ${catLabel} 极化配合物)`,
          hasIntermediate: true,
          stages: [
            {
              kind: 'reactants',
              shortLabel: '极化配合物',
              label: `${hal}δ⁺–${hal}δ⁻–${catLabel} 极化活化态：${rText}`,
              xi: 0.0,
              description: `${catLabel} 与 ${hal}₂ 配位极化形成亲电配合物 ${hal}δ⁺–${hal}δ⁻–${catLabel}（非游离 ${hal}⁺），靠近芳环 π 电子云。`,
            },
            {
              kind: 'ts',
              shortLabel: 'TS1‡',
              label: `芳环 π 进攻 ${hal}δ⁺ 过渡态 [TS1‡]`,
              xi: 0.32,
              description: `芳环 π 电子进攻极化配合物端基 ${hal}δ⁺，同步削弱 ${hal}–${hal} 键并开始形成 C–${hal} 键。`,
            },
            {
              kind: 'intermediate',
              shortLabel: 'Wheland INT',
              label: `Wheland σ-络合物与 [${hal}${catLabel}]⁻ 离子对 [INT]`,
              xi: 0.56,
              description: `ipso-C 转为 sp³ 四面体中心，正电荷在环上邻/对位离域；配位反离子 [${hal}${catLabel}]⁻ 停留在附近准备夺质子。`,
            },
            {
              kind: 'ts',
              shortLabel: 'TS2‡',
              label: `[${hal}${catLabel}]⁻ 夺取 ipso-H⁺ 过渡态 [TS2‡]`,
              xi: 0.82,
              description: `反离子 [${hal}${catLabel}]⁻ 夺取 ipso-H⁺ 释放 H${hal}，芳环瞬间恢复 6π 芳香性并再生 ${catLabel} 催化剂。`,
            },
            {
              kind: 'product',
              shortLabel: '产物',
              label: `芳环取代产物与 H${hal}：${pText}`,
              xi: 1.0,
              description: `生成目标卤代芳烃与 H${hal}，${catLabel} 催化剂完全再生并进入下一轮催化循环。`,
            },
          ],
        };
      }

      if (isHetCat) {
        return {
          archetype: 'general',
          mechanismName: `多相/均相催化循环机理（${rText} → ${pText}）`,
          hasIntermediate: true,
          stages: [
            {
              kind: 'reactants',
              shortLabel: '吸附预组织',
              label: `催化剂活性位点吸附态：${rText}`,
              xi: 0.0,
              description: `底物分子（${rText}）在催化剂表面活性中心或配位中心发生化学吸附，削弱待断键并降低活化能垒。`,
            },
            {
              kind: 'ts',
              shortLabel: 'TS1‡',
              label: '催化活化断键过渡态 [TS1‡]',
              xi: 0.32,
              description: '经表面电子反馈或氧化还原循环，底物关键化学键发生异裂/解离活化。',
            },
            {
              kind: 'intermediate',
              shortLabel: '催化中间态 INT',
              label: '表面/配位催化中间体 [INT]',
              xi: 0.58,
              description: '底物碎片与催化活性中心形成短暂表面配位或高价氧化态中间体，随后完成重组与电子回传。',
            },
            {
              kind: 'ts',
              shortLabel: 'TS2‡',
              label: '产物脱附与催化剂再生 [TS2‡]',
              xi: 0.82,
              description: `产物片段（${pText}）重组并从活性位点脱附，催化剂恢复初始价态进入下一循环。`,
            },
            {
              kind: 'product',
              shortLabel: '产物',
              label: `脱附产物与再生催化剂：${pText}`,
              xi: 1.0,
              description: `释放最终产物 ${pText}，催化剂在总反应前后化学计量不消耗。`,
            },
          ],
        };
      }

      if (isThermalDecomp) {
        return {
          archetype: 'general',
          mechanismName: `热力学驱动分解/重组机理（${rText} → ${pText}）`,
          hasIntermediate: false,
          stages: [
            {
              kind: 'reactants',
              shortLabel: '热活化态',
              label: `高温振动激发态：${rText}`,
              xi: 0.0,
              description: `热能注入使 ${rText} 晶格或弱键振动幅度显著增大，体系向高熵分解方向倾斜。`,
            },
            {
              kind: 'ts',
              shortLabel: 'TS‡',
              label: '键断裂与气体脱出过渡态 [TS‡]',
              xi: 0.52,
              description: '最弱化学键发生热裂解，挥发性小分子脱离固/液相框架并推动熵增驱动力。',
            },
            {
              kind: 'product',
              shortLabel: '产物',
              label: `热分解最终产物：${pText}`,
              xi: 1.0,
              description: `残余骨架重排为热力学更稳定的产物相：${pText}。`,
            },
          ],
        };
      }

      return {
        archetype: 'general',
        mechanismName: `物种驱动重组机理（${rText} → ${pText}）`,
        hasIntermediate: true,
        stages: [
          {
            kind: 'reactants',
            shortLabel: '反应物',
            label: `反应物碰撞预组织：${rText}`,
            xi: 0.0,
            description: `${rText} 沿活性位点偶极与前线轨道互补方向接近，形成反应前体复合体。`,
          },
          {
            kind: 'ts',
            shortLabel: 'TS1‡',
            label: '成键–极化过渡态 [TS1‡]',
            xi: 0.32,
            description: `${rText} 活性中心发生电荷重分布，目标新键开始建立而待断旧键同步拉长。`,
          },
          {
            kind: 'intermediate',
            shortLabel: '重组中间体 INT',
            label: '短暂配位/加合中间体 [INT]',
            xi: 0.56,
            description: `在向 ${pText} 转化过程中形成的局域势能极小态，决定区域选择性与副反应分支。`,
          },
          {
            kind: 'ts',
            shortLabel: 'TS2‡',
            label: '解离与构象弛豫 [TS2‡]',
            xi: 0.82,
            description: '旧键彻底断裂，离去片段与主产物分离并释放反应自由能。',
          },
          {
            kind: 'product',
            shortLabel: '产物',
            label: `完整产物：${pText}`,
            xi: 1.0,
            description: `体系最终弛豫至平衡产物组合：${pText}。`,
          },
        ],
      };
    }
  }
}

function cloneSimpleGraph(g: ChemGraph, newId: string): ChemGraph {
  return {
    ...g,
    id: newId,
    sdf_3d: null,
    overlays: {
      ...g.overlays,
      partial_charges: [],
      fukui_nucleophilic: null,
      fukui_electrophilic: null,
      hbd_atoms: [],
      hba_atoms: [],
      diagnostics: [],
    },
    atoms: g.atoms.map((a) => ({
      ...a,
      pos_2d: [a.pos_2d[0], a.pos_2d[1]],
      pos_3d: null,
    })),
    bonds: g.bonds.map((b) => ({ ...b })),
  };
}

function findSixMemberedAromaticRing(g: ChemGraph): number[] | null {
  const amap = new Map(g.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number; arom?: boolean }>>();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order, arom: b.is_aromatic });
    adj.get(b.to)?.push({ to: b.from, order: b.order, arom: b.is_aromatic });
  }
  const cIds = g.atoms.filter((a) => a.atomic_num === 6).map((a) => a.id);
  let ring6: number[] | null = null;
  for (const start of cIds) {
    const dfs = (curr: number, path: number[]) => {
      if (ring6) return;
      for (const e of adj.get(curr) ?? []) {
        if (e.to === start && path.length === 6) {
          let dbl = 0;
          let arom = 0;
          for (let i = 0; i < 6; i++) {
            const u = path[i];
            const v = path[(i + 1) % 6];
            const be = (adj.get(u) ?? []).find((x) => x.to === v);
            if (be?.order === 2) dbl++;
            if (be?.arom || be?.order === 4) arom++;
          }
          if (dbl === 3 || arom >= 5) {
            ring6 = [...path];
            return;
          }
        }
        if (path.length < 6 && !path.includes(e.to) && amap.get(e.to)?.atomic_num === 6) {
          dfs(e.to, [...path, e.to]);
        }
      }
    };
    dfs(start, [start]);
    if (ring6) break;
  }
  return ring6;
}

function buildTetrahedralLewisCounterion(
  incomingHalZ: number,
  catalystFormula: string
): { graph: ChemGraph; title: string; iupacEn: string; formula: string } | null {
  let metalZ = 0;
  let metalSym = '';
  let ligZ = 0;
  let ligSym = '';
  if (/^(?:FeCl3|Cl3Fe)$/.test(catalystFormula)) {
    metalZ = 26;
    metalSym = 'Fe';
    ligZ = 17;
    ligSym = 'Cl';
  } else if (/^(?:FeBr3|Br3Fe)$/.test(catalystFormula)) {
    metalZ = 26;
    metalSym = 'Fe';
    ligZ = 35;
    ligSym = 'Br';
  } else if (/^(?:AlCl3|Cl3Al)$/.test(catalystFormula)) {
    metalZ = 13;
    metalSym = 'Al';
    ligZ = 17;
    ligSym = 'Cl';
  } else if (/^(?:AlBr3|Br3Al)$/.test(catalystFormula)) {
    metalZ = 13;
    metalSym = 'Al';
    ligZ = 35;
    ligSym = 'Br';
  } else {
    return null;
  }
  const inSym = incomingHalZ === 17 ? 'Cl' : 'Br';
  const r = 48;
  const d = Math.round(r * 0.72);
  // 对称 45° 四配位平面投影，2D SVG 中不重叠且辨识度高
  const dirs: Array<[number, number]> = [
    [-d, -d],
    [d, -d],
    [d, d],
    [-d, d],
  ];
  const atoms: ChemGraph['atoms'] = [
    {
      id: 1,
      atomic_num: metalZ,
      formal_charge: -1,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: [0, 0],
      pos_3d: null,
    },
    {
      id: 2,
      atomic_num: incomingHalZ,
      formal_charge: 0,
      lone_pairs: 3,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: dirs[0],
      pos_3d: null,
    },
    ...[3, 4, 5].map((id, i) => ({
      id,
      atomic_num: ligZ,
      formal_charge: 0,
      lone_pairs: 3,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: dirs[i + 1],
      pos_3d: null,
    })),
  ];
  const bonds: ChemGraph['bonds'] = [2, 3, 4, 5].map((to, idx) => ({
    id: idx + 1,
    from: 1,
    to,
    order: 1,
    stereo: 'None' as const,
    is_aromatic: false,
  }));
  const formula =
    incomingHalZ === ligZ ? `[${metalSym}${ligSym}₄]⁻` : `[${inSym}${metalSym}${ligSym}₃]⁻`;
  const metalEn = metalSym === 'Fe' ? 'ferrate(III)' : 'aluminate';
  const iupacEn =
    incomingHalZ === ligZ
      ? `${ligSym === 'Br' ? 'tetrabromo' : 'tetrachloro'}${metalEn}`
      : incomingHalZ === 35
        ? `bromotrichloro${metalEn}`
        : `tribromochloro${metalEn}`;
  return {
    graph: {
      id: `int-counterion-${metalSym.toLowerCase()}-${inSym.toLowerCase()}`,
      revision: 1,
      atoms,
      bonds,
      overlays: {
        partial_charges: atoms.map(() => 0),
        charge_source: 'GasteigerL1',
        fukui_nucleophilic: null,
        fukui_electrophilic: null,
        hbd_atoms: [],
        hba_atoms: [],
        diagnostics: [],
      },
    },
    title: formula,
    iupacEn,
    formula,
  };
}

/**
 * 为分步机理自动构建可渲染的 2D 关键中间体分子图（供机理卡片「查看反应中间体」展开展示）。
 */
export function buildReactionIntermediates(opts: {
  title: string;
  reactionClass?: string;
  reactants: Array<{ title: string; graph: ChemGraph }>;
  products?: Array<{ title: string; graph: ChemGraph }>;
  catalysts?: Array<{ title: string; graph: ChemGraph }>;
}): ReactionIntermediateBlueprint[] {
  const archetype = detectMechanismArchetype(opts.title, opts.reactionClass);
  const results: ReactionIntermediateBlueprint[] = [];

  if (archetype === 'electrophilic_aromatic') {
    const areneEntry = opts.reactants.find((r) => findSixMemberedAromaticRing(r.graph) !== null);
    if (areneEntry) {
      const ring6 = findSixMemberedAromaticRing(areneEntry.graph)!;
      const g = cloneSimpleGraph(areneEntry.graph, 'int-sear-wheland');
      const amap = new Map(g.atoms.map((a) => [a.id, a]));
      const ringSet = new Set(ring6);
      // 选择带氢的碳作为 ipso 进攻位点（优先选外部最空旷的环碳）
      let ipsoIdx = 0;
      for (let i = 0; i < 6; i++) {
        const a = amap.get(ring6[i])!;
        const hasExtHeavy = g.bonds.some(
          (b) =>
            (b.from === a.id && !ringSet.has(b.to) && amap.get(b.to)?.atomic_num !== 1) ||
            (b.to === a.id && !ringSet.has(b.from) && amap.get(b.from)?.atomic_num !== 1)
        );
        if (!hasExtHeavy) {
          ipsoIdx = i;
          break;
        }
      }
      const ipsoId = ring6[ipsoIdx];
      const orthoPlusId = ring6[(ipsoIdx + 1) % 6];

      // 定位 6 环中心与 ipso 外法向量
      let cx = 0;
      let cy = 0;
      for (const cid of ring6) {
        const a = amap.get(cid)!;
        cx += a.pos_2d[0];
        cy += a.pos_2d[1];
      }
      cx /= 6;
      cy /= 6;
      const ipsoAtom = amap.get(ipsoId)!;
      let ux = ipsoAtom.pos_2d[0] - cx;
      let uy = ipsoAtom.pos_2d[1] - cy;
      const uLen = Math.hypot(ux, uy) || 1;
      ux /= uLen;
      uy /= uLen;
      // 垂直切向量，让 H 与 E 向两侧张开呈四面体视角
      const tx = -uy;
      const ty = ux;

      // 重置环内键为 Wheland 芳鎓离子局域双键：(ipso+2)=(ipso+3), (ipso+4)=(ipso+5)，ipso 两侧为单键
      const d1u = ring6[(ipsoIdx + 2) % 6];
      const d1v = ring6[(ipsoIdx + 3) % 6];
      const d2u = ring6[(ipsoIdx + 4) % 6];
      const d2v = ring6[(ipsoIdx + 5) % 6];
      for (const b of g.bonds) {
        if (ringSet.has(b.from) && ringSet.has(b.to)) {
          b.is_aromatic = false;
          const isD1 = (b.from === d1u && b.to === d1v) || (b.from === d1v && b.to === d1u);
          const isD2 = (b.from === d2u && b.to === d2v) || (b.from === d2v && b.to === d2u);
          b.order = isD1 || isD2 ? 2 : 1;
        }
      }
      for (const cid of ring6) {
        const a = amap.get(cid)!;
        a.is_aromatic = false;
      }
      const orthoAtom = amap.get(orthoPlusId)!;
      orthoAtom.formal_charge = 1;

      // 移除 ipso 原有隐式/显式 H 并补上显式 H + 亲电基团
      const existingHBondIdx = g.bonds.findIndex(
        (b) =>
          (b.from === ipsoId && amap.get(b.to)?.atomic_num === 1) ||
          (b.to === ipsoId && amap.get(b.from)?.atomic_num === 1)
      );
      if (existingHBondIdx >= 0) {
        const hb = g.bonds[existingHBondIdx];
        const hid = hb.from === ipsoId ? hb.to : hb.from;
        g.bonds.splice(existingHBondIdx, 1);
        g.atoms = g.atoms.filter((a) => a.id !== hid);
      }
      ipsoAtom.implicit_h = 0;

      let nextAtomId = Math.max(0, ...g.atoms.map((a) => a.id)) + 1;
      let nextBondId = Math.max(0, ...g.bonds.map((b) => b.id)) + 1;

      // 估算当前 2D 坐标系的平均键长（默认 50px），确保新增基团比例自然不重叠
      const ringBondLens: number[] = [];
      for (const b of g.bonds) {
        const a1 = amap.get(b.from);
        const a2 = amap.get(b.to);
        if (a1 && a2) {
          const bl = Math.hypot(a1.pos_2d[0] - a2.pos_2d[0], a1.pos_2d[1] - a2.pos_2d[1]);
          if (bl > 1) ringBondLens.push(bl);
        }
      }
      const bLen =
        ringBondLens.length > 0
          ? ringBondLens.reduce((s, v) => s + v, 0) / ringBondLens.length
          : 50;

      // 添加显式 ipso-H（标记为活性位氢，确保在智能模式和自定义「活性位氢」勾选时始终显式渲染）
      const hId = nextAtomId++;
      g.atoms.push({
        id: hId,
        atomic_num: 1,
        formal_charge: 0,
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: 0,
        is_active_site_h: true,
        pos_2d: [
          ipsoAtom.pos_2d[0] + (ux * 0.78 - tx * 0.62) * bLen,
          ipsoAtom.pos_2d[1] + (uy * 0.78 - ty * 0.62) * bLen,
        ],
        pos_3d: null,
      });
      g.bonds.push({ id: nextBondId++, from: ipsoId, to: hId, order: 1, stereo: 'None', is_aromatic: false });

      // 识别亲电试剂（Br2 / Cl2 / HNO3 / H2SO4）
      const halReactant = opts.reactants.find((r) => {
        const f = computeSummary(r.graph).formula;
        return f === 'Br2' || f === 'Cl2';
      });
      const isNitration = /硝化|hno3|硝酸|nitrat/i.test(`${opts.title} ${opts.reactionClass ?? ''}`);
      const isSulfonation = /磺化|h2so4|硫酸|sulfon/i.test(`${opts.title} ${opts.reactionClass ?? ''}`);

      let elecLabel = 'E';
      let counterion: { graph: ChemGraph; title: string; iupacEn: string; formula: string } | null = null;
      if (halReactant) {
        const f = computeSummary(halReactant.graph).formula;
        const halZ = f === 'Cl2' ? 17 : 35;
        elecLabel = halZ === 17 ? 'Cl' : 'Br';
        const eId = nextAtomId++;
        g.atoms.push({
          id: eId,
          atomic_num: halZ,
          formal_charge: 0,
          lone_pairs: 3,
          radical_electrons: 0,
          implicit_h: 0,
          pos_2d: [
            ipsoAtom.pos_2d[0] + (ux * 0.85 + tx * 0.65) * bLen,
            ipsoAtom.pos_2d[1] + (uy * 0.85 + ty * 0.65) * bLen,
          ],
          pos_3d: null,
        });
        g.bonds.push({ id: nextBondId++, from: ipsoId, to: eId, order: 1, stereo: 'None', is_aromatic: false });
        for (const cat of opts.catalysts ?? []) {
          const cf = computeSummary(cat.graph).formula;
          const ci = buildTetrahedralLewisCounterion(halZ, cf);
          if (ci) {
            counterion = ci;
            break;
          }
        }
      } else if (isNitration) {
        elecLabel = 'NO₂';
        const nId = nextAtomId++;
        const o1Id = nextAtomId++;
        const o2Id = nextAtomId++;
        const nx = ipsoAtom.pos_2d[0] + (ux * 0.85 + tx * 0.62) * bLen;
        const ny = ipsoAtom.pos_2d[1] + (uy * 0.85 + ty * 0.62) * bLen;
        g.atoms.push(
          { id: nId, atomic_num: 7, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [nx, ny], pos_3d: null },
          { id: o1Id, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [nx + (ux * 0.72 + tx * 0.58) * bLen, ny + (uy * 0.72 + ty * 0.58) * bLen], pos_3d: null },
          { id: o2Id, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [nx + (ux * 0.72 - tx * 0.58) * bLen, ny + (uy * 0.72 - ty * 0.58) * bLen], pos_3d: null }
        );
        g.bonds.push(
          { id: nextBondId++, from: ipsoId, to: nId, order: 1, stereo: 'None', is_aromatic: false },
          { id: nextBondId++, from: nId, to: o1Id, order: 2, stereo: 'None', is_aromatic: false },
          { id: nextBondId++, from: nId, to: o2Id, order: 1, stereo: 'None', is_aromatic: false }
        );
      } else if (isSulfonation) {
        elecLabel = 'SO₃H';
        const sId = nextAtomId++;
        const o1Id = nextAtomId++;
        const o2Id = nextAtomId++;
        const o3Id = nextAtomId++;
        const sx = ipsoAtom.pos_2d[0] + (ux * 0.85 + tx * 0.62) * bLen;
        const sy = ipsoAtom.pos_2d[1] + (uy * 0.85 + ty * 0.62) * bLen;
        g.atoms.push(
          { id: sId, atomic_num: 16, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [sx, sy], pos_3d: null },
          { id: o1Id, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [sx + (ux * 0.72 + tx * 0.62) * bLen, sy + (uy * 0.72 + ty * 0.62) * bLen], pos_3d: null },
          { id: o2Id, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [sx + (ux * 0.72 - tx * 0.62) * bLen, sy + (uy * 0.72 - ty * 0.62) * bLen], pos_3d: null },
          { id: o3Id, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [sx + ux * 0.95 * bLen, sy + uy * 0.95 * bLen], pos_3d: null }
        );
        g.bonds.push(
          { id: nextBondId++, from: ipsoId, to: sId, order: 1, stereo: 'None', is_aromatic: false },
          { id: nextBondId++, from: sId, to: o1Id, order: 2, stereo: 'None', is_aromatic: false },
          { id: nextBondId++, from: sId, to: o2Id, order: 2, stereo: 'None', is_aromatic: false },
          { id: nextBondId++, from: sId, to: o3Id, order: 1, stereo: 'None', is_aromatic: false }
        );
      }

      if (elecLabel !== 'E') {
        const sum = computeSummary(g);
        const isPlainBenzene = computeSummary(areneEntry.graph).formula === 'C6H6';
        const elecPrefixEn =
          elecLabel === 'Br'
            ? 'bromo'
            : elecLabel === 'Cl'
              ? 'chloro'
              : elecLabel === 'NO₂'
                ? 'nitro'
                : elecLabel === 'SO₃H'
                  ? 'sulfo'
                  : 'substituted ';
        const iupacEn = isPlainBenzene
          ? `6-${elecPrefixEn}cyclohexa-2,4-dien-1-ylium`
          : `${elecPrefixEn}arenium cation`;
        results.push({
          title: 'Wheland σ-络合物',
          iupacEn,
          role: '关键中间体 [INT]',
          formula: `[${sum.formula}]⁺`,
          xi: 0.55,
          description: `受进攻 ipso-C 暂时转为四面体 sp³ 构型（同时连接 H 与 –${elecLabel}），正电荷在其余 5 个环碳（邻/对位）间离域；随后经 TS2‡ 脱去 ipso-H⁺ 恢复 6π 芳香性。`,
          graph: g,
          ...(counterion
            ? {
                counterionTitle: counterion.title,
                counterionIupacEn: counterion.iupacEn,
                counterionFormula: counterion.formula,
                counterionGraph: counterion.graph,
              }
            : {}),
        });
      }
    }
  } else if (archetype === 'acyl_substitution' || archetype === 'carbonyl_addition') {
    const carbEntry = opts.reactants.find((r) =>
      r.graph.bonds.some((b) => {
        if (b.order !== 2) return false;
        const a1 = r.graph.atoms.find((a) => a.id === b.from);
        const a2 = r.graph.atoms.find((a) => a.id === b.to);
        return (a1?.atomic_num === 6 && a2?.atomic_num === 8) || (a1?.atomic_num === 8 && a2?.atomic_num === 6);
      })
    );
    if (carbEntry) {
      const g = cloneSimpleGraph(carbEntry.graph, 'int-tetrahedral-alkoxide');
      const coBond = g.bonds.find((b) => {
        if (b.order !== 2) return false;
        const a1 = g.atoms.find((a) => a.id === b.from);
        const a2 = g.atoms.find((a) => a.id === b.to);
        return (a1?.atomic_num === 6 && a2?.atomic_num === 8) || (a1?.atomic_num === 8 && a2?.atomic_num === 6);
      });
      if (coBond) {
        const cAtom = g.atoms.find((a) => a.id === coBond.from && a.atomic_num === 6) ?? g.atoms.find((a) => a.id === coBond.to)!;
        const oAtom = g.atoms.find((a) => a.id === (coBond.from === cAtom.id ? coBond.to : coBond.from))!;
        coBond.order = 1;
        oAtom.formal_charge = -1;
        oAtom.lone_pairs = 3;
        const nextAtomId = Math.max(0, ...g.atoms.map((a) => a.id)) + 1;
        const nextBondId = Math.max(0, ...g.bonds.map((b) => b.id)) + 1;
        const isHydride = /nabh4|lialh4|dibal|氢负离子|还原/i.test(`${opts.title} ${opts.reactionClass ?? ''}`);
        const dx = cAtom.pos_2d[0] - oAtom.pos_2d[0];
        const dy = cAtom.pos_2d[1] - oAtom.pos_2d[1];
        const len = Math.hypot(dx, dy) || 50;
        const ux = dx / len;
        const uy = dy / len;
        const tx = -uy;
        const ty = ux;
        g.atoms.push({
          id: nextAtomId,
          atomic_num: isHydride ? 1 : 8,
          formal_charge: 0,
          lone_pairs: isHydride ? 0 : 2,
          radical_electrons: 0,
          implicit_h: isHydride ? 0 : 1,
          ...(isHydride ? { is_active_site_h: true } : {}),
          pos_2d: [cAtom.pos_2d[0] + (ux * 0.75 + tx * 0.55) * len, cAtom.pos_2d[1] + (uy * 0.75 + ty * 0.55) * len],
          pos_3d: null,
        });
        g.bonds.push({ id: nextBondId, from: cAtom.id, to: nextAtomId, order: 1, stereo: 'None', is_aromatic: false });
        const sum = computeSummary(g);
        results.push({
          title: archetype === 'acyl_substitution' ? '四面体氧负离子中间体' : '四面体烷氧阴离子',
          iupacEn:
            archetype === 'acyl_substitution'
              ? 'tetrahedral oxyanion intermediate'
              : 'tetrahedral alkoxide intermediate',
          role: '关键中间体 [INT]',
          formula: `[${sum.formula}]⁻`,
          xi: 0.55,
          description:
            archetype === 'acyl_substitution'
              ? '亲核试剂进攻羰基碳后，sp² 羰基碳锥化为 sp³ 四面体氧负离子中间体，随后氧孤对电子回推消除离去基。'
              : '亲核/氢负离子转移至羰基碳后形成四面体烷氧阴离子中间体，经后处理质子化得到产物醇。',
          graph: g,
        });
      }
    }
  }

  // v0.8.0: 卡宾 α-消除与单/三线态环丙烷化中间体（与 Carbene 教学关统一）
  if (results.length === 0) {
    const allItems = [...opts.reactants, ...(opts.catalysts ?? []), ...(opts.products ?? [])];
    const allFormulas = allItems.map((it) => computeSummary(it.graph).formula);
    const allText = `${opts.title} ${opts.reactionClass ?? ''} ${allItems.map((it) => it.title).join(' ')}`.toLowerCase();
    const isCarbeneGen =
      /carbene_ccl2_generation|α-消除|二氯卡宾生成|生成单线态卡宾/.test(allText) ||
      (allFormulas.some((f) => f === 'CHCl3' || f === 'CCl3H') &&
        allFormulas.some((f) => f === 'CCl2' || f === 'Cl2C'));
    const isTripletCarbeneCyclo =
      /carbene_triplet_skell|三线态.*环丙烷|三线态.*分步|skell/.test(allText) ||
      (allText.includes('三线态') && (allText.includes('环丙烷') || allText.includes('丁烯')));
    const isSingletCarbeneCyclo =
      /carbene_singlet_cyclopropanation|单线态.*立体保持|单线态.*环丙烷|2e 协同环加成/.test(allText) ||
      (allText.includes('单线态') && allText.includes('ccl') && (allText.includes('环丙烷') || allText.includes('丁烯')));

    if (isCarbeneGen) {
      const cl3cGraph: ChemGraph = {
        id: 'int-carbene-cl3c',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 6, formal_charge: -1, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [260, 190], pos_3d: null },
          { id: 2, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [260, 122], pos_3d: null },
          { id: 3, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [202, 224], pos_3d: null },
          { id: 4, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [318, 224], pos_3d: null },
        ],
        bonds: [
          { id: 1, from: 1, to: 2, order: 1, stereo: 'None', is_aromatic: false },
          { id: 2, from: 1, to: 3, order: 1, stereo: 'None', is_aromatic: false },
          { id: 3, from: 1, to: 4, order: 1, stereo: 'None', is_aromatic: false },
        ],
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
      results.push({
        title: '三氯甲基负离子 (Cl₃C⁻)',
        iupacEn: 'trichloromethanide',
        role: '碳负离子中间体 [INT]',
        formula: 'Cl₃C⁻',
        xi: 0.45,
        description:
          '强碱 HO⁻ 先可逆夺取氯仿弱酸性 α-H 形成三氯甲基碳负离子 [Cl₃C⁻]，随后发生 α-消除脱去 Cl⁻，生成二价六电子单线态二氯卡宾 :CCl₂（sp² 孤对电子 + 空 2p 轨道）。',
        graph: cl3cGraph,
      });
    } else if (isTripletCarbeneCyclo) {
      const diradGraph: ChemGraph = {
        id: 'int-carbene-diradical',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 1, implicit_h: 2, pos_2d: [224, 122], pos_3d: null },
          { id: 2, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 1, pos_2d: [224, 194], pos_3d: null },
          { id: 3, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 1, implicit_h: 1, pos_2d: [296, 194], pos_3d: null },
          { id: 4, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [160, 224], pos_3d: null },
          { id: 5, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [360, 166], pos_3d: null },
        ],
        bonds: [
          { id: 1, from: 1, to: 2, order: 1, stereo: 'None', is_aromatic: false },
          { id: 2, from: 2, to: 3, order: 1, stereo: 'None', is_aromatic: false },
          { id: 3, from: 2, to: 4, order: 1, stereo: 'Wedge', is_aromatic: false },
          { id: 4, from: 3, to: 5, order: 1, stereo: 'Dash', is_aromatic: false },
        ],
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
      results.push({
        title: '1,3-双自由基中间体 (↑↑ → ↑↓)',
        iupacEn: '1,3-diradical intermediate',
        role: '双自由基中间体 [INT]',
        formula: 'C₅H₁₀••',
        xi: 0.52,
        description:
          '三线态卡宾（:CH₂，↑↑）先经单电子鱼钩自由基加合生成开链 1,3-双自由基中间体；C2–C3 单键旋转速率快于系间窜越（ISC 自旋翻转），关环后生成顺/反混合环丙烷（Skell 假说）。',
        graph: diradGraph,
      });
    } else if (isSingletCarbeneCyclo) {
      const tsGraph: ChemGraph = {
        id: 'int-carbene-singlet-ts',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [260, 134], pos_3d: null },
          { id: 2, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [212, 86], pos_3d: null },
          { id: 3, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [308, 86], pos_3d: null },
          { id: 4, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 1, pos_2d: [222, 206], pos_3d: null },
          { id: 5, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 1, pos_2d: [298, 206], pos_3d: null },
          { id: 6, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [158, 232], pos_3d: null },
          { id: 7, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [362, 232], pos_3d: null },
        ],
        bonds: [
          { id: 1, from: 1, to: 2, order: 1, stereo: 'None', is_aromatic: false },
          { id: 2, from: 1, to: 3, order: 1, stereo: 'None', is_aromatic: false },
          { id: 3, from: 4, to: 5, order: 2, stereo: 'None', is_aromatic: false },
          { id: 4, from: 4, to: 6, order: 1, stereo: 'Wedge', is_aromatic: false },
          { id: 5, from: 5, to: 7, order: 1, stereo: 'Wedge', is_aromatic: false },
          { id: 6, from: 1, to: 4, order: 1, stereo: 'None', is_aromatic: false, bond_style: 'Dative' },
          { id: 7, from: 1, to: 5, order: 1, stereo: 'None', is_aromatic: false, bond_style: 'Dative' },
        ],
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
      results.push({
        title: '单线态卡宾协同过渡态 [TS‡]',
        iupacEn: 'singlet carbene concerted cyclopropanation TS',
        role: '协同过渡态 [TS‡ · 立体保持]',
        formula: '[CCl₂···C₄H₈]‡',
        xi: 0.5,
        description:
          '单线态 :CCl₂ 的空 2p 轨道接受烯烃 π 电子，同时其 sp² 孤对电子反馈进入 π* 轨道，经三中心异步协同过渡态一步闭环，原始顺式立体构型 100% 保持。',
        graph: tsGraph,
      });
    }
  }

  // v0.8.0: 无机多相/均相催化循环中间体（如 MnO2 催化 H2O2 / KClO3、I⁻/Fe³⁺ 催化 H2O2）
  if (results.length === 0) {
    const allItems = [...opts.reactants, ...(opts.catalysts ?? [])];
    const allFormulas = allItems.map((it) => computeSummary(it.graph).formula);
    const allText = `${opts.title} ${opts.reactionClass ?? ''} ${allItems.map((it) => it.title).join(' ')}`.toLowerCase();
    const hasMnO2 = allFormulas.some((f) => f === 'MnO2' || f === 'O2Mn') || /mno2|二氧化锰/.test(allText);
    const hasH2O2 = allFormulas.some((f) => f === 'H2O2') || /h2o2|过氧化氢|双氧水/.test(allText);
    const hasKClO3 = allFormulas.some((f) => f === 'ClKO3' || f === 'KClO3') || /kclo3|氯酸钾/.test(allText);
    const hasIodide = allFormulas.some((f) => f === 'IK' || f === 'KI' || f === 'INa' || f === 'NaI' || f === 'I') || /\bki\b|碘化钾|碘离子/.test(allText);
    const hasFeCat = allFormulas.some((f) => f === 'Cl3Fe' || f === 'FeCl3' || f === 'Fe') || /fecl3|三氯化铁|fenton/.test(allText);

    if (hasMnO2 && hasH2O2) {
      // 表面过氧羟基锰中间态 O=Mn(OH)(OOH)
      const surfGraph: ChemGraph = {
        id: 'int-mno2-h2o2-surface',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 25, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: null },
          { id: 2, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [0, -52], pos_3d: null },
          { id: 3, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [-48, 28], pos_3d: null },
          { id: 4, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [48, 28], pos_3d: null },
          { id: 5, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [96, 12], pos_3d: null },
        ],
        bonds: [
          { id: 1, from: 1, to: 2, order: 2, stereo: 'None', is_aromatic: false },
          { id: 2, from: 1, to: 3, order: 1, stereo: 'None', is_aromatic: false },
          { id: 3, from: 1, to: 4, order: 1, stereo: 'None', is_aromatic: false },
          { id: 4, from: 4, to: 5, order: 1, stereo: 'None', is_aromatic: false },
        ],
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
      results.push({
        title: 'MnO₂ 表面过氧羟基中间态',
        iupacEn: 'surface hydroperoxo-manganese(IV) intermediate',
        role: '多相催化表面中间态 [INT]',
        formula: '[MnO(OH)(OOH)]*',
        xi: 0.52,
        description:
          'H₂O₂ 在 MnO₂ 表面活性中心发生氧化还原配位，经 Mn(IV)/Mn(III) 表面价态循环形成过氧羟基中间态，随后与第二分子 H₂O₂ 反应放出 O₂ 与 H₂O 并再生 MnO₂。',
        graph: surfGraph,
      });
    } else if (hasMnO2 && hasKClO3) {
      // 表面高价锰-氯酸根配位中间态 O=Mn(OCl(=O)=O)=O
      const surfGraph: ChemGraph = {
        id: 'int-mno2-kclo3-surface',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 25, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [-45, 0], pos_3d: null },
          { id: 2, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [-85, -36], pos_3d: null },
          { id: 3, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [-85, 36], pos_3d: null },
          { id: 4, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [8, 0], pos_3d: null },
          { id: 5, atomic_num: 17, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [58, 0], pos_3d: null },
          { id: 6, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [96, -34], pos_3d: null },
          { id: 7, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [96, 34], pos_3d: null },
        ],
        bonds: [
          { id: 1, from: 1, to: 2, order: 2, stereo: 'None', is_aromatic: false },
          { id: 2, from: 1, to: 3, order: 2, stereo: 'None', is_aromatic: false },
          { id: 3, from: 1, to: 4, order: 1, stereo: 'None', is_aromatic: false },
          { id: 4, from: 4, to: 5, order: 1, stereo: 'None', is_aromatic: false },
          { id: 5, from: 5, to: 6, order: 2, stereo: 'None', is_aromatic: false },
          { id: 6, from: 5, to: 7, order: 2, stereo: 'None', is_aromatic: false },
        ],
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
      results.push({
        title: 'MnO₂ 表面氯酸根配位中间态',
        iupacEn: 'surface chlorato-manganese oxide intermediate',
        role: '多相催化表面中间态 [INT]',
        formula: '[MnO₂·ClO₃⁻]*',
        xi: 0.55,
        description:
          'ClO₃⁻ 在 MnO₂ 晶格表面配位极化 Cl–O 键（或经短暂高锰酸/锰酸根表面循环），显著降低热分解活化能并加速 O₂ 脱出与 KCl 生成。',
        graph: surfGraph,
      });
    } else if (hasIodide && hasH2O2) {
      // 均相次碘酸根催化循环中间体 IO-
      const ioGraph: ChemGraph = {
        id: 'int-hypoiodite-cycle',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 53, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [-26, 0], pos_3d: null },
          { id: 2, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [26, 0], pos_3d: null },
        ],
        bonds: [{ id: 1, from: 1, to: 2, order: 1, stereo: 'None', is_aromatic: false }],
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
      results.push({
        title: '次碘酸根催化中间体 (IO⁻)',
        iupacEn: 'hypoiodite anion',
        role: '均相催化循环中间体 [INT]',
        formula: 'IO⁻',
        xi: 0.52,
        description:
          '第一步 H₂O₂ + I⁻ → H₂O + IO⁻（决速步）生成次碘酸根中间体；第二步 IO⁻ + H₂O₂ → H₂O + O₂ + I⁻ 快速再生 I⁻ 催化剂。',
        graph: ioGraph,
      });
    } else if (hasFeCat && hasH2O2) {
      const ohRadGraph: ChemGraph = {
        id: 'int-fenton-oh-radical',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 1, implicit_h: 0, pos_2d: [-22, 0], pos_3d: null },
          { id: 2, atomic_num: 1, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, is_active_site_h: true, pos_2d: [24, 0], pos_3d: null },
        ],
        bonds: [{ id: 1, from: 1, to: 2, order: 1, stereo: 'None', is_aromatic: false }],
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
      results.push({
        title: '羟基自由基 ·OH (Fenton 催化循环)',
        iupacEn: 'hydroxyl radical',
        role: '均相催化循环中间体 [INT]',
        formula: '·OH',
        xi: 0.5,
        description:
          'Fe³⁺/Fe²⁺ 氧化还原循环催化均裂 H₂O₂ 生成 ·OH / ·OOH 活性自由基中间体，最终歧化放出 O₂ 与 H₂O 并再生 Fe³⁺。',
        graph: ohRadGraph,
      });
    }
  }

  return results;
}
