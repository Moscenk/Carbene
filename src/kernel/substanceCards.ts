/**
 * 物质「微观卡片」与「宏观卡片」双视图知识引擎
 * - 宏观卡片：实验室真实器皿形态（烧杯/试剂瓶/棕色瓶/广口瓶/气瓶）、颜色、发烟/挥发特性、气味、遇水/空气行为与储存规范
 * - 微观卡片：空间构型、中心杂化、极性/偶极矩、电子结构特征与典型反应位点
 * 对高频经典试剂（如三氯化磷 PCl3、二氯亚砜、溴素、高锰酸钾、五水硫酸铜等）提供精编实验数据，
 * 其余数万条词条依据熔沸点/分类/GHS/SMILES 自动推导，确保全库零空白。
 */

import type { SubstanceEntry } from '../data/substanceEncyclopedia';
import rawCuratedDualCards from '../data/substance_cards.json';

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

const CURATED_DUAL_CARDS: Record<string, SubstanceDualCardProfile> =
  rawCuratedDualCards as unknown as Record<string, SubstanceDualCardProfile>;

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
  } else if (entry.category === '溶剂') {
    physicalState = 'liquid';
  }

  const isFuming =
    /发烟|遇水剧烈|水解|酸雾|fuming|hcl|socl|pocl|pcl|ticl|bbr3|bf3/.test(textAll) ||
    entry.ghsHazards.some((h) => h.includes('遇水'));
  const isLightSensitive = /避光|光敏|过氧|棕色|卤素|钯|银|碘/.test(textAll);

  const hasValid = (s?: string) => Boolean(s && s.trim() && s.trim() !== '—' && s.trim() !== '-');
  const mpLabel = hasValid(entry.mpC) ? entry.mpC : '';
  const bpLabel = hasValid(entry.bpC) ? entry.bpC : '';
  const mpBpClause = [mpLabel ? `熔点 ${mpLabel}` : '', bpLabel ? `沸点 ${bpLabel}` : '']
    .filter(Boolean)
    .join('，');

  let fillColor = physicalState === 'liquid' ? '#dbeafe' : physicalState === 'gas' ? '#e0f2fe' : '#f1f5f9';
  let accentColor = physicalState === 'liquid' ? '#93c5fd' : '#cbd5e1';
  if (/Cu(?![a-z])/.test(entry.formula)) {
    fillColor = '#3b82f6';
    accentColor = '#93c5fd';
  } else if (/Fe(?![a-z])|Pd(?![a-z])/.test(entry.formula)) {
    fillColor = '#eab308';
    accentColor = '#fde047';
  } else if (/\bi2\b|碘单质|碘水|碘蒸气|高锰酸|mno4/.test(textAll) || /^I2$/.test(entry.formula.trim())) {
    fillColor = '#581c87';
    accentColor = '#a855f7';
  } else if (/\bbr2\b|液溴|溴水|溴单质/.test(textAll) || /^Br2$/.test(entry.formula.trim())) {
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
        : entry.category === '催化与金属试剂'
          ? '结晶粉末 / 金属配合物固体'
          : '白色或浅色结晶性固体粉末';

  const sceneCaption =
    physicalState === 'gas'
      ? `高压钢瓶中储存的 ${entry.nameZh} 气体${bpLabel ? `（沸点 ${bpLabel}）` : ''}，通风橱控流使用`
      : physicalState === 'liquid'
        ? isFuming
          ? `烧杯/试剂瓶中易挥发并伴随酸雾的液态 ${entry.nameZh}${bpLabel ? `（沸点 ${bpLabel}）` : ''}`
          : `试剂瓶中澄明流动的液态 ${entry.nameZh}${mpBpClause ? `（${mpBpClause}）` : ''}`
        : `广口瓶中形态稳定的固态 ${entry.nameZh}${mpLabel ? `（熔点 ${mpLabel}）` : ''}`;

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
    hasOHorNH || hasValid(entry.pka)
      ? '中等至强极性（具氢键给/受体或显著偶极）'
      : hasHalogen
        ? '弱至中等极性（含极化碳-卤或杂原子-卤键）'
        : '弱极性 / 非极性分子';

  const electronicFeature =
    entry.category === '氧化与还原剂'
      ? '具高活性氧化还原前沿轨道（高能 HOMO 供电子或低能 LUMO 受电子）'
      : entry.category === '催化与金属试剂'
        ? '具配位活性孤对电子或 d 轨道金属催化中心'
        : hasCarbonyl
          ? '羰基碳具亲电性（低能 π* LUMO），氧原子具孤对电子亲核性'
          : hasAromatic
            ? '离域 π 电子云提供共轭稳定性与芳香亲电/偶联反应位点'
            : '共价键极性分布决定其溶剂化能力与反应选择性';

  const reactiveSites = entry.typicalUses || '按官能团极性与空间位阻参与对应反应';
  const extraParts = [
    hasValid(entry.density) ? `密度 ${entry.density}` : '',
    hasValid(entry.pka) ? `pKa ${entry.pka}` : '',
  ].filter(Boolean);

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
      extraPhysical: extraParts.length > 0 ? extraParts.join('；') : undefined,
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
