import { PERIODIC_ELEMENTS } from '../kernel/periodicTableData';
import type { SubstanceEntry } from '../kernel/substanceEncyclopedia';

export const WATER_SOLVENT_ENTRY: SubstanceEntry = {
  id: 'water',
  nameZh: '水',
  nameEn: 'Water',
  aliases: ['H2O', 'H₂O', '纯水', '去离子水', '蒸馏水', '氧化氢', '一氧化二氢', 'aqua'],
  cas: '7732-18-5',
  category: '溶剂',
  formula: 'H₂O',
  mw: 18.015,
  smiles: 'O',
  mpC: '0.0 °C',
  bpC: '100.0 °C',
  density: '0.998 g/mL (20 °C)',
  pka: '14.0 (25 °C)',
  solubility: '极性质子通用溶剂，与甲醇、乙醇、丙酮、DMF、DMSO、THF、乙腈等混溶',
  ghsHazards: [],
  safetyTips: '遇活泼金属（Na/K/Li）、金属氢化物（NaH/LiAlH₄）、酰氯、PCl₃/SOCl₂ 等会剧烈放热或释气。',
  typicalUses: '最常用的极性质子溶剂与通用无机/有机反应介质、萃取洗涤及淬灭试剂。',
};

const DIATOMIC_ELEMENT_SPEC: Record<
  string,
  { formula: string; smiles: string; mwMult: number; zhSuffix?: string }
> = {
  H: { formula: 'H₂', smiles: '[H][H]', mwMult: 2, zhSuffix: '气' },
  N: { formula: 'N₂', smiles: 'N#N', mwMult: 2, zhSuffix: '气' },
  O: { formula: 'O₂', smiles: 'O=O', mwMult: 2, zhSuffix: '气' },
  F: { formula: 'F₂', smiles: 'FF', mwMult: 2, zhSuffix: '气' },
  Cl: { formula: 'Cl₂', smiles: 'ClCl', mwMult: 2, zhSuffix: '气' },
  Br: { formula: 'Br₂', smiles: 'BrBr', mwMult: 2 },
  I: { formula: 'I₂', smiles: 'II', mwMult: 2 },
};

export const PERIODIC_ELEMENTAL_SUBSTANCES: SubstanceEntry[] = PERIODIC_ELEMENTS.map((el) => {
  const di = DIATOMIC_ELEMENT_SPEC[el.sym];
  const isGas = el.phase === 'gas';
  const isMetal =
    el.cat === 'alkali' ||
    el.cat === 'alkaline' ||
    el.cat === 'transition' ||
    el.cat === 'post' ||
    el.cat === 'lanth' ||
    el.cat === 'act';
  const nameZh = di?.zhSuffix
    ? `${el.zh}${di.zhSuffix}`
    : isGas && el.cat === 'noble'
      ? `${el.zh}气`
      : el.zh;
  const formula = di ? di.formula : el.sym;
  const smiles = di ? di.smiles : `[${el.sym}]`;
  const mw = Math.round(el.mass * (di?.mwMult ?? 1) * 1000) / 1000;
  const mpC = el.mpK !== null ? `${(el.mpK - 273.15).toFixed(1)} °C` : '—';
  const bpC = el.bpK !== null ? `${(el.bpK - 273.15).toFixed(1)} °C` : '—';
  const density = el.density !== null ? `${el.density} ${isGas ? 'g/L' : 'g/cm³'}` : '—';
  const aliases = Array.from(
    new Set(
      [
        el.sym,
        el.zh,
        `${el.zh}单质`,
        `单质${el.zh}`,
        ...(isMetal ? [`金属${el.zh}`] : []),
        ...(di ? [di.formula.replace('₂', '2')] : []),
        el.enName,
      ].filter((x) => x && x !== nameZh)
    )
  );
  return {
    id: `elem-${el.z}-${el.sym.toLowerCase()}`,
    nameZh,
    nameEn: el.enName,
    aliases,
    cas: '',
    category: isGas ? '气体' : '单质',
    formula,
    mw,
    smiles,
    mpC,
    bpC,
    density,
    solubility: isMetal ? '不溶于水（部分活泼金属遇水剧烈反应）' : isGas ? '气态单质' : '元素单质',
    ghsHazards: [],
    safetyTips: `${el.zh}（${el.sym}，原子序数 ${el.z}，常见氧化态 ${el.oxStates}，晶体结构 ${el.crystal}）。`,
    typicalUses: el.notes || `${el.zh}（${el.sym}）单质。`,
  };
});
