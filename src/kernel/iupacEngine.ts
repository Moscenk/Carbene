/**
 * 离线 IUPAC 系统命名与结构互转引擎（严格最小位次编号 + 字母序消歧 + OPSIN/STOUT sidecar 协同）
 * - 名称 → SMILES：覆盖中英文烷/烯/炔/环烷、多位次取代卤代烃/醇/酮/醛/羧酸/胺，以及邻/间/对取代苯系
 * - 结构 → 系统命名：
 *   1. 主链筛选优先包含主官能团与最大不饱和度，再按最长链长度筛选
 *   2. 严格遵循 IUPAC 2013 最小位次规则：主官能团位次 > 重键（双/三键）最小位次 > 取代基最小位次组 > 取代基字母序最小位次
 *   3. 自动归并同类取代基（di/tri/tetra）、按英文字母序排列（bromo < chloro < ethyl < fluoro < iodo < methyl），
 *      消除多余连字符（例如 1-bromobutane 而非 1-bromo-butane / 4-bromo-butane）
 *   4. 复杂多环/桥环/螺环可通过 data/models/ 可选接入本地 OPSIN / STOUT ONNX sidecar 或联网 OPSIN
 */

import { resolveSubatomicParticleInfo, getNuclideEnglishName } from './nuclearChemEngine';
import { generateIupacNameWasmSync } from './chemCoreWasm';
import type { AtomNode, ChemGraph } from './types';
import { computeSummary } from './localKernel';
import { detectHeliceneOrder } from '../editor2d/cageLayoutTemplates';

const INORGANIC_FORMULA_EN: Record<string, string> = {
  H2O: 'water (oxidane)',
  OH2: 'water (oxidane)',
  H3N: 'ammonia (azane)',
  NH3: 'ammonia (azane)',
  ClH: 'hydrogen chloride',
  HCl: 'hydrogen chloride',
  BrH: 'hydrogen bromide',
  HBr: 'hydrogen bromide',
  FH: 'hydrogen fluoride',
  HF: 'hydrogen fluoride',
  HI: 'hydrogen iodide',
  IH: 'hydrogen iodide',
  H2S: 'hydrogen sulfide',
  H2O2: 'hydrogen peroxide',
  H2O4S: 'sulfuric acid',
  H2SO4: 'sulfuric acid',
  H2O3S: 'sulfurous acid',
  H2SO3: 'sulfurous acid',
  H2O7S2: 'pyrosulfuric acid (oleum)',
  HNO3: 'nitric acid',
  HNO2: 'nitrous acid',
  H3O4P: 'phosphoric acid',
  H3PO4: 'phosphoric acid',
  BH3O3: 'boric acid',
  ClHO4: 'perchloric acid',
  ClHO3: 'chloric acid',
  ClHO: 'hypochlorous acid',
  Cl2OS: 'thionyl chloride',
  Cl2O2S: 'sulfuryl chloride',
  O3S: 'sulfur trioxide',
  O2S: 'sulfur dioxide',
  Cl3P: 'phosphorus trichloride',
  Cl5P: 'phosphorus pentachloride',
  Cl3OP: 'phosphoryl chloride',
  Br3P: 'phosphorus tribromide',
  F3P: 'phosphorus trifluoride',
  PF3: 'phosphorus trifluoride',
  F5P: 'phosphorus pentafluoride',
  PF5: 'phosphorus pentafluoride',
  AsF5: 'arsenic pentafluoride',
  F5As: 'arsenic pentafluoride',
  AsF3: 'arsenic trifluoride',
  F3As: 'arsenic trifluoride',
  AsCl3: 'arsenic trichloride',
  Cl3As: 'arsenic trichloride',
  AsBr3: 'arsenic tribromide',
  Br3As: 'arsenic tribromide',
  AsI3: 'arsenic triiodide',
  I3As: 'arsenic triiodide',
  SbF5: 'antimony pentafluoride',
  F5Sb: 'antimony pentafluoride',
  SbCl5: 'antimony pentachloride',
  Cl5Sb: 'antimony pentachloride',
  SbCl3: 'antimony trichloride',
  Cl3Sb: 'antimony trichloride',
  F6S: 'sulfur hexafluoride',
  SF6: 'sulfur hexafluoride',
  F4S: 'sulfur tetrafluoride',
  SF4: 'sulfur tetrafluoride',
  F4Si: 'silicon tetrafluoride',
  SiF4: 'silicon tetrafluoride',
  Cl4Ge: 'germanium tetrachloride',
  GeCl4: 'germanium tetrachloride',
  ClF3: 'chlorine trifluoride',
  F3Cl: 'chlorine trifluoride',
  BrF3: 'bromine trifluoride',
  F3Br: 'bromine trifluoride',
  F5I: 'iodine pentafluoride',
  IF5: 'iodine pentafluoride',
  F7I: 'iodine heptafluoride',
  IF7: 'iodine heptafluoride',
  F2Xe: 'xenon difluoride',
  XeF2: 'xenon difluoride',
  F4Xe: 'xenon tetrafluoride',
  XeF4: 'xenon tetrafluoride',
  F6Xe: 'xenon hexafluoride',
  XeF6: 'xenon hexafluoride',
  F6Se: 'selenium hexafluoride',
  SeF6: 'selenium hexafluoride',
  O5P2: 'phosphorus pentoxide',
  O10P4: 'phosphorus pentoxide',
  O6P4: 'tetraphosphorus hexoxide',
  P4O6: 'tetraphosphorus hexoxide',
  P4S3: 'tetraphosphorus trisulfide',
  S3P4: 'tetraphosphorus trisulfide',
  P4S10: 'tetraphosphorus decasulfide',
  S10P4: 'tetraphosphorus decasulfide',
  P4: 'white phosphorus',
  S8: 'octasulfur',
  AlCl3: 'aluminum chloride',
  Cl3Fe: 'iron(III) chloride',
  Br3Fe: 'iron(III) bromide',
  BF3: 'boron trifluoride',
  BBr3: 'boron tribromide',
  Cl2Zn: 'zinc chloride',
  Cl2Cu: 'copper(II) chloride',
  ClCu: 'copper(I) chloride',
  Cl2Mg: 'magnesium chloride',
  CaCl2: 'calcium chloride',
  Cl4Ti: 'titanium(IV) chloride',
  Cl4Sn: 'tin(IV) chloride',
  HNaO: 'sodium hydroxide',
  HKO: 'potassium hydroxide',
  HLiO: 'lithium hydroxide',
  CaH2O2: 'calcium hydroxide',
  H2MgO2: 'magnesium hydroxide',
  BaH2O2: 'barium hydroxide',
  ClNa: 'sodium chloride',
  ClK: 'potassium chloride',
  BrNa: 'sodium bromide',
  BrK: 'potassium bromide',
  INa: 'sodium iodide',
  IK: 'potassium iodide',
  FNa: 'sodium fluoride',
  FK: 'potassium fluoride',
  AgCl: 'silver chloride',
  AgBr: 'silver bromide',
  AgI: 'silver iodide',
  ClH4N: 'ammonium chloride',
  KMnO4: 'potassium permanganate',
  MnNaO4: 'sodium permanganate',
  Cr2K2O7: 'potassium dichromate',
  CrO3: 'chromium trioxide',
  MnO2: 'manganese dioxide',
  O4Os: 'osmium tetroxide',
  BH4Na: 'sodium borohydride',
  AlH4Li: 'lithium aluminum hydride',
  HNa: 'sodium hydride',
  HK: 'potassium hydride',
  HLi: 'lithium hydride',
  CaH2: 'calcium hydride',
  BH3: 'borane',
  B2H6: 'diborane',
  AgNO3: 'silver nitrate',
  NNaO3: 'sodium nitrate',
  KNO3: 'potassium nitrate',
  NNaO2: 'sodium nitrite',
  ClNaO: 'sodium hypochlorite',
  Na2O4S: 'sodium sulfate',
  HNaO4S: 'sodium bisulfate',
  K2O4S: 'potassium sulfate',
  HKO4S: 'potassium bisulfate',
  CuO4S: 'copper(II) sulfate',
  MgO4S: 'magnesium sulfate',
  BaO4S: 'barium sulfate',
  Na2O3S: 'sodium sulfite',
  Na2O3S2: 'sodium thiosulfate',
  H2NaO4P: 'monosodium phosphate',
  HNa2O4P: 'disodium phosphate',
  Na3O4P: 'trisodium phosphate',
  H2: 'hydrogen',
  N2: 'nitrogen',
  O2: 'oxygen',
  O3: 'ozone',
  F2: 'fluorine',
  Cl2: 'chlorine',
  Br2: 'bromine',
  I2: 'iodine',
  NO: 'nitric oxide',
  NO2: 'nitrogen dioxide',
  N2O: 'nitrous oxide',
  H4N2: 'hydrazine',
  H3NO: 'hydroxylamine',
  // Single-carbon inorganic compounds
  CO: 'carbon monoxide',
  CO2: 'carbon dioxide',
  CHN: 'hydrogen cyanide',
  CNNa: 'sodium cyanide',
  CKN: 'potassium cyanide',
  CHNaO3: 'sodium bicarbonate',
  CNa2O3: 'sodium carbonate',
  CK2O3: 'potassium carbonate',
  CCaO3: 'calcium carbonate',
};

function identifyOfflineInorganicName(graph: ChemGraph): string | null {
  const { formula } = computeSummary(graph);
  const charge = graph.atoms.reduce((acc, a) => acc + (a.formal_charge || 0), 0);
  if (charge > 0) {
    if (formula === 'H3O') return 'hydronium ion';
    if (formula === 'H4N') return 'ammonium ion';
    if (formula === 'NO2') return 'nitronium ion';
    if (formula === 'HO3S') return 'protonated sulfur trioxide';
  } else if (charge < 0) {
    if (formula === 'HO') return 'hydroxide ion';
    if (formula === 'HO4S') return 'bisulfate ion';
    if (formula === 'O4S') return 'sulfate ion';
    if (formula === 'NO3') return 'nitrate ion';
    if (formula === 'Cl') return 'chloride ion';
    if (formula === 'Br') return 'bromide ion';
    if (formula === 'F') return 'fluoride ion';
    if (formula === 'I') return 'iodide ion';
    if (formula === 'CN') return 'cyanide ion';
  }
  if (INORGANIC_FORMULA_EN[formula]) {
    return INORGANIC_FORMULA_EN[formula];
  }
  const hasCarbon = graph.atoms.some((a) => a.atomic_num === 6);
  return hasCarbon ? null : formula;
}

const EN_CHAIN: Record<string, number> = {
  meth: 1, eth: 2, prop: 3, but: 4, pent: 5, hex: 6, hept: 7, oct: 8, non: 9, dec: 10, undec: 11, dodec: 12,
};
const ZH_CHAIN: Record<string, number> = {
  甲: 1, 乙: 2, 丙: 3, 丁: 4, 戊: 5, 己: 6, 庚: 7, 辛: 8, 壬: 9, 癸: 10,
};
const EN_CHAIN_NAME = ['', 'meth', 'eth', 'prop', 'but', 'pent', 'hex', 'hept', 'oct', 'non', 'dec', 'undec', 'dodec'];
const MULTIPLIERS = ['', '', 'di', 'tri', 'tetra', 'penta', 'hexa', 'hepta', 'octa'];

const SUBSTITUENT_MAP: Record<string, string> = {
  fluoro: 'F', chloro: 'Cl', bromo: 'Br', iodo: 'I',
  methyl: 'C', ethyl: 'CC', propyl: 'CCC', isopropyl: 'C(C)C',
  hydroxy: 'O', amino: 'N', nitro: '[N+](=O)[O-]', cyano: 'C#N', phenyl: 'c1ccccc1',
  氟: 'F', 氯: 'Cl', 溴: 'Br', 碘: 'I',
  甲基: 'C', 乙基: 'CC', 丙基: 'CCC', 羟基: 'O', 氨基: 'N', 硝基: '[N+](=O)[O-]', 氰基: 'C#N', 苯基: 'c1ccccc1',
};

/**
 * 尝试离线解析规则的中英文系统命名（如 1-bromobutane、2-bromopropane、butan-2-ol、3-methylpentan-2-one、1,2-dibromoethane、2-溴丙烷、1-丁醇、对氯苯甲酸）
 */
export function parseSimpleIupacOffline(raw: string): { name: string; smiles: string } | null {
  const q = raw.trim();
  const lower = q.toLowerCase();

  // 0. 中文常见甲苯磺酸 / 酯类 / 苯系直接解析
  const zhTsa = q.match(/^([邻间对])甲苯磺酸$/);
  if (zhTsa) {
    const smi =
      zhTsa[1] === '邻'
        ? 'Cc1ccccc1S(=O)(=O)O'
        : zhTsa[1] === '间'
          ? 'Cc1cccc(S(=O)(=O)O)c1'
          : 'Cc1ccc(S(=O)(=O)O)cc1';
    return { name: q, smiles: smi };
  }
  const zhEster = q.match(/^(甲|乙|丙|丁|戊|己|苯甲)酸(甲|乙|丙|丁|戊|己|异丙|叔丁|苯)酯$/);
  if (zhEster) {
    const acylMap: Record<string, string> = {
      甲: 'C(=O)', 乙: 'CC(=O)', 丙: 'CCC(=O)', 丁: 'CCCC(=O)', 戊: 'CCCCC(=O)', 己: 'CCCCCC(=O)', 苯甲: 'c1ccccc1C(=O)',
    };
    const alcMap: Record<string, string> = {
      甲: 'OC', 乙: 'OCC', 丙: 'OCCC', 丁: 'OCCCC', 戊: 'OCCCCC', 己: 'OCCCCCC', 异丙: 'OC(C)C', 叔丁: 'OC(C)(C)C', 苯: 'Oc1ccccc1',
    };
    return { name: q, smiles: `${acylMap[zhEster[1]]}${alcMap[zhEster[2]]}` };
  }
  const enEster = lower.match(/^(methyl|ethyl|propyl|butyl|isopropyl|phenyl)\s+(formate|acetate|propanoate|propionate|butanoate|butyrate|benzoate)$/);
  if (enEster) {
    const alcMap: Record<string, string> = {
      methyl: 'OC', ethyl: 'OCC', propyl: 'OCCC', butyl: 'OCCCC', isopropyl: 'OC(C)C', phenyl: 'Oc1ccccc1',
    };
    const acylMap: Record<string, string> = {
      formate: 'C(=O)', acetate: 'CC(=O)', propanoate: 'CCC(=O)', propionate: 'CCC(=O)',
      butanoate: 'CCCC(=O)', butyrate: 'CCCC(=O)', benzoate: 'c1ccccc1C(=O)',
    };
    return { name: q, smiles: `${acylMap[enEster[2]]}${alcMap[enEster[1]]}` };
  }
  const enTsa = lower.match(/^(?:([234])-methylbenzene|[omp]-toluene)sulfonic acid$/);
  if (enTsa) {
    const pos = enTsa[1] ?? (lower.startsWith('o-') ? '2' : lower.startsWith('m-') ? '3' : '4');
    const smi =
      pos === '2'
        ? 'Cc1ccccc1S(=O)(=O)O'
        : pos === '3'
          ? 'Cc1cccc(S(=O)(=O)O)c1'
          : 'Cc1ccc(S(=O)(=O)O)cc1';
    return { name: q, smiles: smi };
  }

  // 1. 中文对/间/邻取代苯系快速规则：如 对氯苯甲酸、邻硝基苯酚、间溴苯胺、4-甲基苯磺酸
  const zhAr = q.match(/^([邻间对]|2-|3-|4-)(氟|氯|溴|碘|甲基|乙基|羟基|氨基|硝基|氰基)(苯甲酸|苯磺酸|苯酚|苯胺|苯甲醛|苯乙酮|苯甲酰氯|苯甲腈|苯)$/);
  if (zhAr) {
    const pos = zhAr[1];
    const sub = SUBSTITUENT_MAP[zhAr[2]];
    const core = zhAr[3];
    const coreGroup: Record<string, string> = {
      苯甲酸: 'OC(=O)',
      苯磺酸: 'OS(=O)(=O)',
      苯酚: 'O',
      苯胺: 'N',
      苯甲醛: 'O=C',
      苯乙酮: 'CC(=O)',
      苯甲酰氯: 'ClC(=O)',
      苯甲腈: 'N#C',
      苯: '',
    };
    const g = coreGroup[core];
    if (sub !== undefined) {
      if (!g) return { name: q, smiles: `${sub}c1ccccc1` };
      const smi =
        pos === '邻' || pos === '2-'
          ? `${g}c1(${sub})ccccc1`
          : pos === '间' || pos === '3-'
            ? `${g}c1cccc(${sub})c1`
            : `${g}c1ccc(${sub})cc1`;
      return { name: q, smiles: smi };
    }
  }

  // 2. 英文链状/单环系统命名（支持 cis-/trans-/(Z)-/(E)- 顺反前缀，及多位次如 1,2-dibromoethane、but-2-ene、cis-2-butene）
  let enBody = lower;
  let enStereoEZ: 'Z' | 'E' | null = null;
  const enStereoPrefix = enBody.match(/^(?:\(?([ze])\)?-|(cis|trans)-)/i);
  if (enStereoPrefix) {
    const tag = (enStereoPrefix[1] || enStereoPrefix[2] || '').toLowerCase();
    enStereoEZ = tag === 'z' || tag === 'cis' ? 'Z' : 'E';
    enBody = enBody.slice(enStereoPrefix[0].length);
  }
  const enMatch = enBody.match(
    /^(?:(\d+(?:,\d+)*)-)?(?:di|tri|tetra)?(fluoro|chloro|bromo|iodo|methyl|ethyl|propyl|hydroxy|amino)?-?(cyclo)?(meth|eth|prop|but|pent|hex|hept|oct|non|dec)(?:an|en|yn)?(?:(?:-?(\d+)-)?(ane|ene|yne|ol|al|one|oic acid|amine))?$/
  );
  if (enMatch && enMatch[4]) {
    const subLocs = enMatch[1]
      ? enMatch[1].split(',').map((s) => Number(s)).filter((v) => Number.isFinite(v))
      : [1];
    const subKey = enMatch[2];
    const isCyclo = Boolean(enMatch[3]);
    const n = EN_CHAIN[enMatch[4]];
    const sufLoc = enMatch[5] ? Number(enMatch[5]) : (subKey ? 1 : (subLocs[0] ?? 1));
    const suffix = enMatch[6] || (enBody.endsWith('ene') ? 'ene' : enBody.endsWith('yne') ? 'yne' : 'ane');

    if (n >= 1 && n <= 12) {
      if (isCyclo && n >= 3) {
        const ringAtoms = Array.from({ length: n }, () => 'C');
        if (subKey && SUBSTITUENT_MAP[subKey]) {
          for (const loc of subLocs) {
            if (loc >= 1 && loc <= n) ringAtoms[loc - 1] += `(${SUBSTITUENT_MAP[subKey]})`;
          }
        }
        if (suffix === 'ol') ringAtoms[0] += '(O)';
        else if (suffix === 'one') ringAtoms[0] += '(=O)';
        else if (suffix === 'amine') ringAtoms[0] += '(N)';
        const bond1 = suffix === 'ene' ? '=' : '';
        return { name: q, smiles: `${ringAtoms[0]}1${bond1}${ringAtoms.slice(1).join('')}1` };
      }

      const branches: string[][] = Array.from({ length: n }, () => []);
      if (subKey && SUBSTITUENT_MAP[subKey]) {
        for (const loc of subLocs) {
          if (loc >= 1 && loc <= n) branches[loc - 1].push(SUBSTITUENT_MAP[subKey]);
        }
      }
      if (suffix === 'ol' && sufLoc >= 1 && sufLoc <= n) branches[sufLoc - 1].push('O');
      else if (suffix === 'amine' && sufLoc >= 1 && sufLoc <= n) branches[sufLoc - 1].push('N');
      else if (suffix === 'al') branches[0].push('=O');
      else if (suffix === 'oic acid') {
        branches[0].push('=O');
        branches[0].push('O');
      } else if (suffix === 'one') {
        const kLoc = Math.min(n - 1, Math.max(2, sufLoc));
        branches[kLoc - 1].push('=O');
      }

      // 1,2-二取代乙烯的顺反立体 SMILES（如 cis-1,2-dichloroethene -> Cl/C=C\Cl）
      if (
        enStereoEZ &&
        suffix === 'ene' &&
        n === 2 &&
        branches[0].length === 1 &&
        branches[1].length === 1
      ) {
        const slash2 = enStereoEZ === 'Z' ? '\\' : '/';
        return { name: q, smiles: `${branches[0][0]}/C=C${slash2}${branches[1][0]}` };
      }

      let smi = '';
      for (let i = 0; i < n; i++) {
        if (i > 0) {
          if (suffix === 'ene' && i === sufLoc) smi += '=';
          else if (suffix === 'yne' && i === sufLoc) smi += '#';
          else if (enStereoEZ && suffix === 'ene' && sufLoc >= 2 && sufLoc <= n - 2) {
            if (i === sufLoc - 1) smi += '/';
            else if (i === sufLoc + 1) smi += enStereoEZ === 'Z' ? '\\' : '/';
          }
        }
        smi += 'C';
        for (const br of branches[i]) {
          smi += `(${br})`;
        }
      }
      return { name: q, smiles: smi };
    }
  }

  let zhBody = q;
  let zhStereoEZ: 'Z' | 'E' | null = null;
  const zhStereoPrefix = zhBody.match(/^(?:(?:顺式?|反式?)-?|\(?([ZEze])\)?-)/);
  if (zhStereoPrefix) {
    const rawPre = zhStereoPrefix[0];
    const ezChar = zhStereoPrefix[1]?.toUpperCase();
    zhStereoEZ = rawPre.startsWith('顺') || ezChar === 'Z' ? 'Z' : 'E';
    zhBody = zhBody.slice(rawPre.length);
  }
  const zhMatch = zhBody.match(
    /^(?:(\d+(?:,\d+)*)-)?(?:二|三|四)?(氟|氯|溴|碘|甲基|乙基|羟基|氨基)?(环)?(甲|乙|丙|丁|戊|己|庚|辛|壬|癸)(?:-?(\d+)-)?(烷|烯|炔|醇|醛|酮|酸|胺)$/
  );
  if (zhMatch && zhMatch[4]) {
    const locs = zhMatch[1]
      ? zhMatch[1].split(',').map((s) => Number(s)).filter((v) => Number.isFinite(v))
      : [1];
    const subKey = zhMatch[2];
    const isCyclo = Boolean(zhMatch[3]);
    const n = ZH_CHAIN[zhMatch[4]];
    const sufLocZh = zhMatch[5] ? Number(zhMatch[5]) : null;
    const suf = zhMatch[6];
    if (isCyclo && n >= 3) {
      const ringAtoms = Array.from({ length: n }, () => 'C');
      if (subKey && SUBSTITUENT_MAP[subKey]) {
        for (const loc of locs) {
          if (loc >= 1 && loc <= n) ringAtoms[loc - 1] += `(${SUBSTITUENT_MAP[subKey]})`;
        }
      }
      if (suf === '醇') ringAtoms[0] += '(O)';
      else if (suf === '酮') ringAtoms[0] += '(=O)';
      else if (suf === '胺') ringAtoms[0] += '(N)';
      const b1 = suf === '烯' ? '=' : '';
      return { name: q, smiles: `${ringAtoms[0]}1${b1}${ringAtoms.slice(1).join('')}1` };
    }
    const branches: string[][] = Array.from({ length: n }, () => []);
    if (subKey && SUBSTITUENT_MAP[subKey]) {
      for (const loc of locs) {
        if (loc >= 1 && loc <= n) branches[loc - 1].push(SUBSTITUENT_MAP[subKey]);
      }
    }
    const pos = Math.min(n, Math.max(1, sufLocZh ?? (subKey ? 1 : (locs[0] ?? 1))));
    if (suf === '醇') branches[pos - 1].push('O');
    else if (suf === '胺') branches[pos - 1].push('N');
    else if (suf === '醛') branches[0].push('=O');
    else if (suf === '酸') {
      branches[0].push('=O');
      branches[0].push('O');
    } else if (suf === '酮') {
      branches[Math.min(n - 1, Math.max(2, pos)) - 1].push('=O');
    }
    if (
      zhStereoEZ &&
      suf === '烯' &&
      n === 2 &&
      branches[0].length === 1 &&
      branches[1].length === 1
    ) {
      const slash2 = zhStereoEZ === 'Z' ? '\\' : '/';
      return { name: q, smiles: `${branches[0][0]}/C=C${slash2}${branches[1][0]}` };
    }
    let smi = '';
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        if (suf === '烯' && i === pos) smi += '=';
        else if (suf === '炔' && i === pos) smi += '#';
        else if (zhStereoEZ && suf === '烯' && pos >= 2 && pos <= n - 2) {
          if (i === pos - 1) smi += '/';
          else if (i === pos + 1) smi += zhStereoEZ === 'Z' ? '\\' : '/';
        }
      }
      smi += 'C';
      for (const br of branches[i]) smi += `(${br})`;
    }
    return { name: q, smiles: smi };
  }

  return null;
}

interface ChainBranchSub {
  loc: number;
  name: string;
  /** 用于 IUPAC 字母序排序（忽略括号、数字位次及倍数前缀，保留构型字母外的主词根） */
  alphaKey: string;
}

function stripAlphaDecorators(name: string): string {
  const cleaned = name
    .replace(/^\(|\)$/g, '')
    .replace(/^(?:\d+(?:,\d+)*-)+/, '');
  return cleaned;
}

function formatSubstituentList(
  subs: ChainBranchSub[],
  orderedLen: number,
  alwaysShowLoc = true
): string[] {
  const grouped = new Map<string, { locs: number[]; alphaKey: string; rawName: string }>();
  for (const s of subs) {
    const entry = grouped.get(s.name);
    if (entry) {
      entry.locs.push(s.loc);
    } else {
      grouped.set(s.name, { locs: [s.loc], alphaKey: s.alphaKey, rawName: s.name });
    }
  }
  return Array.from(grouped.values())
    .sort((a, b) => a.alphaKey.localeCompare(b.alphaKey) || a.rawName.localeCompare(b.rawName))
    .map(({ locs, rawName }) => {
      locs.sort((a, b) => a - b);
      const isComplex = /[\d,\-()]/.test(rawName);
      if (isComplex) {
        const inner = rawName.startsWith('(') && rawName.endsWith(')') ? rawName : `(${rawName})`;
        if (locs.length > 1) {
          const mult = locs.length === 2 ? 'bis' : locs.length === 3 ? 'tris' : 'tetrakis';
          return `${locs.join(',')}-${mult}${inner}`;
        }
        return `${locs[0]}-${inner}`;
      }
      const mult = MULTIPLIERS[locs.length] ?? `${locs.length}-`;
      const showLoc = alwaysShowLoc || orderedLen > 2 || locs.length > 1;
      return showLoc ? `${locs.join(',')}-${mult}${rawName}` : `${mult}${rawName}`;
    });
}

function findLongestCarbonPathFromRoot(
  rootCId: number,
  forbidden: Set<number>,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>
): number[] {
  let best: number[] = [rootCId];
  const visited = new Set<number>([...forbidden, rootCId]);
  let dfsSteps = 0;
  const MAX_STEPS = 4000;
  const dfs = (cur: number, path: number[]) => {
    if (++dfsSteps > MAX_STEPS) return;
    if (path.length > best.length) best = [...path];
    for (const n of adj.get(cur) ?? []) {
      if (dfsSteps > MAX_STEPS) return;
      if (visited.has(n.to)) continue;
      if (atomMap.get(n.to)?.atomic_num !== 6) continue;
      visited.add(n.to);
      path.push(n.to);
      dfs(n.to, path);
      path.pop();
      visited.delete(n.to);
    }
  };
  dfs(rootCId, [rootCId]);
  return best;
}

/**
 * 命名以 `rootCId` 为 1 号位连接点（母链相连）的碳基侧链或烷氧（-OR）/酰氧（-OCOR）取代基，
 * 自动递归识别侧链上的羟基、羰基氧、卤素与烷基分支（如 `(2,3-dihydroxypropoxy)`、`methyl`、`acetoxy`）。
 */
function nameCarbonRadicalFromRoot(
  rootCId: number,
  parentNodeId: number,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>,
  chainSet: Set<number>,
  asAlkoxy = false
): string {
  const rootAtom = atomMap.get(rootCId);
  if (!rootAtom) return asAlkoxy ? 'oxy' : 'yl';

  // 检测酰基 / 酰氧基 (-O-C(=O)R)
  if (asAlkoxy) {
    const rootNbrs = (adj.get(rootCId) ?? []).filter((n) => n.to !== parentNodeId);
    const hasDblO = rootNbrs.some(
      (n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8
    );
    const methylOnly =
      rootNbrs.length === 2 &&
      hasDblO &&
      rootNbrs.some((n) => {
        if (n.order !== 1 || atomMap.get(n.to)?.atomic_num !== 6) return false;
        const cNbrs = (adj.get(n.to) ?? []).filter((x) => x.to !== rootCId);
        return cNbrs.length === 0;
      });
    if (methylOnly) return 'acetoxy';
  }

  // 检测直接连接的苯环 (Ph- / PhO- / BnO-)
  const ringCheckVisited = new Set<number>([parentNodeId]);
  const chainPath = findLongestCarbonPathFromRoot(
    rootCId,
    new Set<number>([...chainSet, parentNodeId]),
    atomMap,
    adj
  );
  const subChainSet = new Set(chainPath);
  const subBranches: ChainBranchSub[] = [];
  const doubleLocs: number[] = [];

  for (let i = 0; i < chainPath.length; i++) {
    const cid = chainPath[i];
    const loc = i + 1;
    if (i + 1 < chainPath.length) {
      const nextId = chainPath[i + 1];
      const b = (adj.get(cid) ?? []).find((n) => n.to === nextId);
      if (b?.order === 2) doubleLocs.push(loc);
    }
    for (const n of adj.get(cid) ?? []) {
      if (n.to === parentNodeId || subChainSet.has(n.to) || chainSet.has(n.to)) continue;
      if (ringCheckVisited.has(n.to)) continue;
      const nb = atomMap.get(n.to);
      if (!nb) continue;
      if (nb.atomic_num === 8) {
        if (n.order === 2) {
          subBranches.push({ loc, name: 'oxo', alphaKey: 'oxo' });
          continue;
        }
        const oNbrs = (adj.get(nb.id) ?? []).filter((x) => x.to !== cid);
        if (oNbrs.length === 0) {
          subBranches.push({ loc, name: 'hydroxy', alphaKey: 'hydroxy' });
          continue;
        }
        if (oNbrs.length === 1 && atomMap.get(oNbrs[0].to)?.atomic_num === 6) {
          const subAlkoxy = nameCarbonRadicalFromRoot(
            oNbrs[0].to,
            nb.id,
            atomMap,
            adj,
            new Set([...chainSet, ...subChainSet]),
            true
          );
          subBranches.push({
            loc,
            name: subAlkoxy,
            alphaKey: stripAlphaDecorators(subAlkoxy),
          });
          continue;
        }
      }
      if (nb.atomic_num === 9) subBranches.push({ loc, name: 'fluoro', alphaKey: 'fluoro' });
      else if (nb.atomic_num === 17) subBranches.push({ loc, name: 'chloro', alphaKey: 'chloro' });
      else if (nb.atomic_num === 35) subBranches.push({ loc, name: 'bromo', alphaKey: 'bromo' });
      else if (nb.atomic_num === 53) subBranches.push({ loc, name: 'iodo', alphaKey: 'iodo' });
      else if (nb.atomic_num === 7) subBranches.push({ loc, name: 'amino', alphaKey: 'amino' });
      else if (nb.atomic_num === 16 || nb.atomic_num === 15 || nb.atomic_num === 14 || nb.atomic_num === 5) {
        const nestedSub = classifyBranchSub(
          nb.id,
          cid,
          atomMap,
          adj,
          new Set([...chainSet, ...subChainSet])
        );
        if (nestedSub) subBranches.push({ loc, ...nestedSub });
      } else if (nb.atomic_num === 6) {
        const alk = nameCarbonRadicalFromRoot(
          nb.id,
          cid,
          atomMap,
          adj,
          new Set([...chainSet, ...subChainSet]),
          false
        );
        subBranches.push({ loc, name: alk, alphaKey: stripAlphaDecorators(alk) });
      }
    }
  }

  const len = Math.min(12, chainPath.length);
  const rootStem = EN_CHAIN_NAME[len] || `C${chainPath.length}`;
  // 简单无取代苯环特例
  const isPurePhenyl =
    len === 6 &&
    doubleLocs.length >= 2 &&
    (adj.get(chainPath[5]) ?? []).some((x) => x.to === chainPath[0]);
  const baseRadical = isPurePhenyl
    ? (asAlkoxy ? 'phenoxy' : 'phenyl')
    : asAlkoxy
      ? `${rootStem}${doubleLocs.length > 0 ? `-${doubleLocs[0]}-en` : ''}oxy`
      : `${rootStem}${doubleLocs.length > 0 ? `-${doubleLocs[0]}-en` : ''}yl`;

  if (subBranches.length === 0) return baseRadical;
  const tokens = formatSubstituentList(subBranches, chainPath.length, true);
  return `${tokens.join('-')}${baseRadical}`;
}

function classifyBranchSub(
  startId: number,
  parentChainId: number,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>,
  chainSet: Set<number>
): { name: string; alphaKey: string } | null {
  const start = atomMap.get(startId);
  if (!start) return null;
  if (start.atomic_num === 9) return { name: 'fluoro', alphaKey: 'fluoro' };
  if (start.atomic_num === 17) return { name: 'chloro', alphaKey: 'chloro' };
  if (start.atomic_num === 35) return { name: 'bromo', alphaKey: 'bromo' };
  if (start.atomic_num === 53) return { name: 'iodo', alphaKey: 'iodo' };
  if (start.atomic_num === 7) {
    const nbrs = adj.get(startId) ?? [];
    if (nbrs.filter((n) => atomMap.get(n.to)?.atomic_num === 8).length >= 2) {
      return { name: 'nitro', alphaKey: 'nitro' };
    }
    return { name: 'amino', alphaKey: 'amino' };
  }
  if (start.atomic_num === 8) {
    const parentBond = (adj.get(parentChainId) ?? []).find((n) => n.to === startId);
    if (parentBond?.order === 2) {
      return { name: 'oxo', alphaKey: 'oxo' };
    }
    const nbrs = (adj.get(startId) ?? []).filter((n) => n.to !== parentChainId);
    if (nbrs.length === 0) return { name: 'hydroxy', alphaKey: 'hydroxy' };
    if (nbrs.length === 1 && atomMap.get(nbrs[0].to)?.atomic_num === 6) {
      const alkoxyName = nameCarbonRadicalFromRoot(
        nbrs[0].to,
        startId,
        atomMap,
        adj,
        chainSet,
        true
      );
      return { name: alkoxyName, alphaKey: stripAlphaDecorators(alkoxyName) };
    }
    return { name: 'alkoxy', alphaKey: 'alkoxy' };
  }
  if (start.atomic_num === 16) {
    // 含硫取代基：-SH (sulfanyl)、-SR (alkylsulfanyl)、-S(=O)R (alkylsulfinyl)、
    // -SO₂R (alkylsulfonyl)、-SO₃H (sulfo)、-S(=O)-S-R ((alkylsulfanyl)sulfinyl)、-S-S-R (alkyldisulfanyl)
    const nbrs = (adj.get(startId) ?? []).filter((n) => n.to !== parentChainId);
    const doubleO = nbrs.filter((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
    const singleO = nbrs.filter((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8);
    const nonO = nbrs.filter((n) => atomMap.get(n.to)?.atomic_num !== 8);
    if (doubleO.length === 2 && singleO.length === 1 && nonO.length === 0) {
      return { name: 'sulfo', alphaKey: 'sulfo' };
    }
    if (nbrs.length === 0) {
      return { name: 'sulfanyl', alphaKey: 'sulfanyl' };
    }
    const sulfurSuffix =
      doubleO.length >= 2 ? 'sulfonyl' : doubleO.length === 1 ? 'sulfinyl' : 'sulfanyl';
    if (nonO.length === 1) {
      const nextAtom = atomMap.get(nonO[0].to);
      if (nextAtom?.atomic_num === 6) {
        const rad = nameCarbonRadicalFromRoot(
          nextAtom.id,
          startId,
          atomMap,
          adj,
          new Set([...chainSet, startId]),
          false
        );
        const wrapped = rad.includes('-') || rad.includes('(') ? `(${rad})` : rad;
        const full = `${wrapped}${sulfurSuffix}`;
        return { name: full, alphaKey: stripAlphaDecorators(full) };
      }
      if (nextAtom?.atomic_num === 16) {
        const s2Nbrs = (adj.get(nextAtom.id) ?? []).filter((n) => n.to !== startId);
        const s2C = s2Nbrs.find((n) => atomMap.get(n.to)?.atomic_num === 6);
        if (s2C && s2Nbrs.length === 1) {
          const rad = nameCarbonRadicalFromRoot(
            s2C.to,
            nextAtom.id,
            atomMap,
            adj,
            new Set([...chainSet, startId, nextAtom.id]),
            false
          );
          const wrapped = rad.includes('-') || rad.includes('(') ? `(${rad})` : rad;
          const full =
            doubleO.length === 1
              ? `(${wrapped}sulfanyl)sulfinyl`
              : doubleO.length >= 2
                ? `(${wrapped}sulfanyl)sulfonyl`
                : `${wrapped}disulfanyl`;
          return { name: full, alphaKey: stripAlphaDecorators(full) };
        }
      }
    }
    return null;
  }
  if (start.atomic_num === 15) {
    const nbrs = (adj.get(startId) ?? []).filter((n) => n.to !== parentChainId);
    const doubleO = nbrs.filter((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
    const singleO = nbrs.filter((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8);
    if (doubleO.length === 1 && singleO.length === 2 && nbrs.length === 3) {
      return { name: 'phosphono', alphaKey: 'phosphono' };
    }
    if (nbrs.length === 0) {
      return { name: 'phosphanyl', alphaKey: 'phosphanyl' };
    }
    return null;
  }
  if (start.atomic_num === 14) {
    const nbrs = (adj.get(startId) ?? []).filter((n) => n.to !== parentChainId);
    if (nbrs.length === 0) return { name: 'silyl', alphaKey: 'silyl' };
    const allMethyl =
      nbrs.length === 3 &&
      nbrs.every((n) => {
        const a = atomMap.get(n.to);
        return a?.atomic_num === 6 && (adj.get(a.id)?.length ?? 0) === 1;
      });
    if (allMethyl) return { name: 'trimethylsilyl', alphaKey: 'trimethylsilyl' };
    return null;
  }
  if (start.atomic_num === 5) {
    const nbrs = (adj.get(startId) ?? []).filter((n) => n.to !== parentChainId);
    const singleO = nbrs.filter((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8);
    if (singleO.length === 2 && nbrs.length === 2) {
      return { name: 'borono', alphaKey: 'borono' };
    }
    return null;
  }
  if (start.atomic_num === 6) {
    // 氰基 (-C#N)
    const cNbrs = adj.get(startId) ?? [];
    if (cNbrs.length <= 2 && cNbrs.some((n) => n.order === 3 && atomMap.get(n.to)?.atomic_num === 7)) {
      return { name: 'cyano', alphaKey: 'cyano' };
    }
    // 醛基 / 羧基 / 烷基支链
    const alkyl = nameCarbonRadicalFromRoot(startId, parentChainId, atomMap, adj, chainSet, false);
    return { name: alkyl, alphaKey: stripAlphaDecorators(alkyl) };
  }
  return null;
}

function getSubtreePriorityKey(
  startId: number,
  forbiddenId: number,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>
): string {
  const seen = new Set<number>([forbiddenId, startId]);
  const frontier: Array<{ id: number; order: number }> = [{ id: startId, order: 1 }];
  const layers: string[] = [];
  for (let depth = 0; depth < 6 && frontier.length > 0; depth++) {
    const nextFrontier: Array<{ id: number; order: number }> = [];
    const tokens: string[] = [];
    for (const item of frontier) {
      const a = atomMap.get(item.id);
      if (!a) continue;
      tokens.push(`${String(a.atomic_num).padStart(3, '0')}_${item.order}`);
      for (const n of adj.get(item.id) ?? []) {
        if (seen.has(n.to)) continue;
        seen.add(n.to);
        nextFrontier.push({ id: n.to, order: n.order });
      }
    }
    tokens.sort().reverse();
    layers.push(tokens.join(','));
    frontier.splice(0, frontier.length, ...nextFrontier);
  }
  return layers.join('|');
}

function detectGeometricAlkeneEZ(
  uId: number,
  vId: number,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>
): 'E' | 'Z' | null {
  const uAtom = atomMap.get(uId);
  const vAtom = atomMap.get(vId);
  if (!uAtom || !vAtom) return null;

  // 若双键在 3~7 元环内，按 IUPAC 常规省略 (E)/(Z)
  const q: number[][] = [[uId]];
  const vis = new Set<number>([uId]);
  while (q.length > 0) {
    const p = q.shift()!;
    if (p.length >= 7) continue;
    const last = p[p.length - 1];
    for (const nb of adj.get(last) ?? []) {
      if (p.length === 1 && nb.to === vId) continue;
      if (nb.to === vId) return null;
      if (!vis.has(nb.to)) {
        vis.add(nb.to);
        q.push([...p, nb.to]);
      }
    }
  }

  const pickHighestPrioritySideAtom = (centerId: number, otherEndId: number): AtomNode | null => {
    const cands = (adj.get(centerId) ?? [])
      .map((n) => atomMap.get(n.to))
      .filter((a): a is AtomNode => Boolean(a && a.id !== otherEndId));
    if (cands.length === 0) return null;
    if (cands.length === 1) return cands[0];
    const k0 = getSubtreePriorityKey(cands[0].id, centerId, atomMap, adj);
    const k1 = getSubtreePriorityKey(cands[1].id, centerId, atomMap, adj);
    if (k0 === k1) return null; // 两个相同取代基，无顺反异构
    return k0 > k1 ? cands[0] : cands[1];
  };

  const pU = pickHighestPrioritySideAtom(uId, vId);
  const pV = pickHighestPrioritySideAtom(vId, uId);
  if (!pU || !pV) return null;

  const dx = vAtom.pos_2d[0] - uAtom.pos_2d[0];
  const dy = vAtom.pos_2d[1] - uAtom.pos_2d[1];
  const crossU = dx * (pU.pos_2d[1] - uAtom.pos_2d[1]) - dy * (pU.pos_2d[0] - uAtom.pos_2d[0]);
  const crossV = dx * (pV.pos_2d[1] - vAtom.pos_2d[1]) - dy * (pV.pos_2d[0] - vAtom.pos_2d[0]);
  if (Math.abs(crossU) < 1e-3 || Math.abs(crossV) < 1e-3) return null;
  return crossU * crossV > 0 ? 'Z' : 'E';
}

function findBenzenoidRing(
  atoms: AtomNode[],
  bonds: ChemGraph['bonds'],
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>
): number[] | null {
  const carbons = atoms.filter((a) => a.atomic_num === 6);
  for (const start of carbons) {
    const stack: Array<{ id: number; path: number[] }> = [{ id: start.id, path: [start.id] }];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur.path.length === 6) {
        const closes = (adj.get(cur.id) ?? []).some((n) => n.to === start.id);
        if (closes) {
          const ringSet = new Set(cur.path);
          const ringBonds = bonds.filter((b) => ringSet.has(b.from) && ringSet.has(b.to));
          const allCarbon = cur.path.every((id) => atomMap.get(id)?.atomic_num === 6);
          const aromaticOrKekule =
            allCarbon &&
            ringBonds.length === 6 &&
            (ringBonds.every((b) => b.is_aromatic) ||
              ringBonds.filter((b) => b.order === 2).length === 3);
          if (aromaticOrKekule) return cur.path;
        }
        continue;
      }
      for (const n of adj.get(cur.id) ?? []) {
        if (atomMap.get(n.to)?.atomic_num !== 6) continue;
        if (cur.path.includes(n.to)) continue;
        if (n.to < start.id) continue;
        stack.push({ id: n.to, path: [...cur.path, n.to] });
      }
    }
  }
  return null;
}

/**
 * 离线结构 → 规范 IUPAC 建议名称（严格遵循 IUPAC 2013 主官能团优先序、最小位次编号与 (E)/(Z) 构型标记）
 */
export function generateOfflineIupacName(
  graph: ChemGraph,
  cipLabels?: Array<{ atomId?: number; label: string }>,
  cipBonds?: Array<{ bondId: number; label: 'E' | 'Z' }>
): string {
  if (graph.atoms.length === 0) return 'Empty';
  // 亚原子粒子与单核素节点优先返回规范英文名，避免回退为分子式而被副标题过滤
  if (graph.atoms.length === 1 && graph.atoms[0].atomic_num <= 0) {
    return resolveSubatomicParticleInfo(graph.atoms[0]).nameEn;
  }
  if (
    graph.atoms.length === 1 &&
    graph.atoms[0].atomic_num > 0 &&
    graph.atoms[0].isotope != null &&
    graph.atoms[0].isotope > 0
  ) {
    return getNuclideEnglishName(graph.atoms[0].atomic_num, graph.atoms[0].isotope);
  }
  const atoms = graph.atoms.filter((a) => a.atomic_num !== 1);
  if (atoms.length === 0) {
    const totalH = graph.atoms.reduce((acc, a) => acc + 1 + (a.implicit_h ?? 0), 0);
    const totalCharge = graph.atoms.reduce((acc, a) => acc + (a.formal_charge ?? 0), 0);
    if (totalH === 2 && totalCharge === 0) return 'Hydrogen';
    if (totalH === 1 && totalCharge === 1) return 'Hydrogen cation';
    if (totalH === 1 && totalCharge === -1) return 'Hydride';
    return identifyOfflineInorganicName(graph) ?? computeSummary(graph).formula;
  }
  const atomMap = new Map<number, AtomNode>(atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    if (!atomMap.has(b.from) || !atomMap.has(b.to)) continue;
    adj.get(b.from)!.push({ to: b.to, order: b.order });
    adj.get(b.to)!.push({ to: b.from, order: b.order });
  }

  const carbons = atoms.filter((a) => a.atomic_num === 6);
  const cationicCarbonIds = new Set(
    carbons.filter((c) => (c.formal_charge ?? 0) > 0).map((c) => c.id)
  );
  const cipBondMap = new Map((cipBonds ?? []).map((c) => [c.bondId, c.label]));
  const stereoPrefix =
    cipLabels && cipLabels.length > 0
      ? `(${cipLabels.map((c) => c.label).join(',')})-`
      : '';

  if (carbons.length === 0) {
    return identifyOfflineInorganicName(graph) ?? computeSummary(graph).formula;
  }

  if (carbons.length === 1) {
    const singleCInorg = identifyOfflineInorganicName(graph);
    if (singleCInorg) return singleCInorg;
  }

  // 有机金属/共价金属配合物（如二异丁基氢化铝、有机铝硝酸盐/羧酸盐、格氏试剂等）不能按纯碳链命名，
  // 否则会丢弃金属中心并误命为 "2-methylpropane" 等烷烃碎片。
  const hasCovalentMetal = atoms.some(
    (a) =>
      [3, 4, 12, 13, 22, 24, 25, 26, 27, 28, 29, 30, 46, 47, 50, 78, 80, 82].includes(a.atomic_num) &&
      (adj.get(a.id)?.length ?? 0) > 0
  );
  if (hasCovalentMetal) {
    return identifyOfflineInorganicName(graph) ?? computeSummary(graph).formula;
  }

  const isCarbonAtom = (cid: number) => atomMap.get(cid)?.atomic_num === 6;
  const hasOHOnCarbon = (cid: number) => isCarbonAtom(cid) && (adj.get(cid) ?? []).some((n) => {
    const nb = atomMap.get(n.to);
    return Boolean(nb && nb.atomic_num === 8 && n.order === 1 && (nb.formal_charge ?? 0) === 0 && (adj.get(nb.id) ?? []).length === 1);
  });
  const hasDblOOnCarbon = (cid: number) => isCarbonAtom(cid) && (adj.get(cid) ?? []).some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
  const getEsterBridgeO = (cid: number): number | null => {
    if (!isCarbonAtom(cid) || !hasDblOOnCarbon(cid) || hasOHOnCarbon(cid)) return null;
    for (const n of adj.get(cid) ?? []) {
      const nb = atomMap.get(n.to);
      if (n.order === 1 && nb?.atomic_num === 8) {
        const oOther = (adj.get(nb.id) ?? []).filter((x) => x.to !== cid);
        if (oOther.length === 1 && atomMap.get(oOther[0].to)?.atomic_num === 6) return nb.id;
      }
    }
    return null;
  };
  const hasAmideOnCarbon = (cid: number) => isCarbonAtom(cid) && hasDblOOnCarbon(cid) && (adj.get(cid) ?? []).some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 7);
  const hasNitrileOnCarbon = (cid: number) => isCarbonAtom(cid) && (adj.get(cid) ?? []).some((n) => n.order === 3 && atomMap.get(n.to)?.atomic_num === 7);
  const hasAmineOnCarbon = (cid: number) => isCarbonAtom(cid) && (adj.get(cid) ?? []).some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 7 && (adj.get(n.to) ?? []).length === 1);

  // IUPAC 优先序：10=-COOH, 8=-COOR, 6=-CONR2, 5=-CN, 4=-CHO, 3=C=O, 2=-OH, 1=-NH2
  const carbonFgRank = (cid: number): number => {
    if (!isCarbonAtom(cid)) return 0;
    const dblO = hasDblOOnCarbon(cid);
    const oh = hasOHOnCarbon(cid);
    if (dblO && oh) return 10; // -COOH
    if (getEsterBridgeO(cid) !== null) return 8; // -C(=O)-OR
    if (hasAmideOnCarbon(cid)) return 6; // -C(=O)N
    if (hasNitrileOnCarbon(cid)) return 5; // -C#N
    if (dblO && (adj.get(cid) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 6).length <= 1) return 4; // -CHO
    if (dblO) return 3; // C=O ketone
    if (oh) return 2; // -OH alcohol
    if (hasAmineOnCarbon(cid)) return 1; // -NH2 amine
    return 0;
  };

  // 单苯环及其常见衍生物识别（含单官能团及多取代苯甲酸/苯酚/苯胺/芳香烃）
  const bzRing = findBenzenoidRing(atoms, graph.bonds, atomMap, adj);
  if (bzRing) {
    const bzSet = new Set(bzRing);
    const acidExts = bzRing.filter((id) =>
      (adj.get(id) ?? []).some((n) => !bzSet.has(n.to) && carbonFgRank(n.to) === 10)
    );
    const extraCarbonsOutsideAcid = atoms.filter(
      (a) =>
        a.atomic_num === 6 &&
        !bzSet.has(a.id) &&
        !acidExts.some((rid) => (adj.get(rid) ?? []).some((n) => n.to === a.id && carbonFgRank(a.id) === 10))
    );
    if (bzRing.length === atoms.length) return 'benzene';
    if (carbons.length === 7 && atoms.length === 7 && extraCarbonsOutsideAcid.length === 1) {
      return 'toluene (methylbenzene)';
    }
    if (carbons.length === 6 && atoms.length === 7) {
      const het = atoms.find((a) => !bzSet.has(a.id));
      if (het?.atomic_num === 8) return 'phenol';
      if (het?.atomic_num === 7) return 'aniline';
      if (het?.atomic_num === 17) return 'chlorobenzene';
      if (het?.atomic_num === 35) return 'bromobenzene';
      if (het?.atomic_num === 9) return 'fluorobenzene';
      if (het?.atomic_num === 53) return 'iodobenzene';
    }
    const nitroExts = bzRing.filter((id) => (adj.get(id) ?? []).some((n) => !bzSet.has(n.to) && atomMap.get(n.to)?.atomic_num === 7 && (adj.get(n.to) ?? []).filter((m) => atomMap.get(m.to)?.atomic_num === 8).length >= 2));
    const isSimpleSubstitutedBenzene = atoms.every(
      (a) =>
        bzSet.has(a.id) ||
        (adj.get(a.id) ?? []).some((n) => bzSet.has(n.to)) ||
        acidExts.some((rid) => (adj.get(rid) ?? []).some((n) => n.to === a.id || (adj.get(n.to) ?? []).some((m) => m.to === a.id))) ||
        nitroExts.some((rid) => (adj.get(rid) ?? []).some((n) => atomMap.get(n.to)?.atomic_num === 7 && (adj.get(n.to) ?? []).some((m) => m.to === a.id && atomMap.get(m.to)?.atomic_num === 8)))
    );
    if (isSimpleSubstitutedBenzene) {
      const hasRingAcid = acidExts.length === 1;
      const ringOhHosts = bzRing.filter((id) =>
        (adj.get(id) ?? []).some((n) => !bzSet.has(n.to) && atomMap.get(n.to)?.atomic_num === 8 && (adj.get(n.to) ?? []).length === 1)
      );
      const ringNh2Hosts = bzRing.filter((id) =>
        (adj.get(id) ?? []).some((n) => !bzSet.has(n.to) && atomMap.get(n.to)?.atomic_num === 7 && (adj.get(n.to) ?? []).length === 1)
      );
      const anchorHosts = hasRingAcid
        ? acidExts
        : ringOhHosts.length > 0
          ? [ringOhHosts[0]]
          : ringNh2Hosts.length > 0
            ? [ringNh2Hosts[0]]
            : bzRing;
      const parentName = hasRingAcid
        ? 'benzoic acid'
        : ringOhHosts.length > 0
          ? 'phenol'
          : ringNh2Hosts.length > 0
            ? 'aniline'
            : 'benzene';

      const evalRingSeq = (seq: number[]) => {
        const subs: ChainBranchSub[] = [];
        for (let i = 0; i < seq.length; i++) {
          const rid = seq[i];
          const loc = i + 1;
          for (const n of adj.get(rid) ?? []) {
            if (bzSet.has(n.to)) continue;
            if (hasRingAcid && loc === 1 && carbonFgRank(n.to) === 10) continue;
            if (!hasRingAcid && parentName === 'phenol' && loc === 1 && atomMap.get(n.to)?.atomic_num === 8 && (adj.get(n.to) ?? []).length === 1) continue;
            if (!hasRingAcid && parentName === 'aniline' && loc === 1 && atomMap.get(n.to)?.atomic_num === 7 && (adj.get(n.to) ?? []).length === 1) continue;
            const sub = classifyBranchSub(n.to, rid, atomMap, adj, bzSet);
            if (sub) subs.push({ loc, ...sub });
          }
        }
        const subLocs = subs.map((s) => s.loc).sort((a, b) => a - b);
        const alphaLocs = [...subs].sort((a, b) => a.alphaKey.localeCompare(b.alphaKey) || a.loc - b.loc).map((s) => s.loc);
        return { subs, subLocs, alphaLocs };
      };

      let bestRingEval = evalRingSeq(bzRing);
      const cmp = (a: number[], b: number[]) => {
        const len = Math.min(a.length, b.length);
        for (let k = 0; k < len; k++) if (a[k] !== b[k]) return a[k] - b[k];
        return a.length - b.length;
      };
      for (const anchor of anchorHosts) {
        const idx = bzRing.indexOf(anchor);
        if (idx < 0) continue;
        const rotFwd = [...bzRing.slice(idx), ...bzRing.slice(0, idx)];
        const rotRev = [rotFwd[0], ...rotFwd.slice(1).reverse()];
        for (const seq of [rotFwd, rotRev]) {
          const ev = evalRingSeq(seq);
          const dLoc = cmp(ev.subLocs, bestRingEval.subLocs);
          if (dLoc < 0 || (dLoc === 0 && cmp(ev.alphaLocs, bestRingEval.alphaLocs) < 0)) {
            bestRingEval = ev;
          }
        }
      }
      const tokens = formatSubstituentList(bestRingEval.subs, 6, true);
      return `${stereoPrefix}${tokens.join('-')}${parentName}`;
    }
  }

  // 经典全碳笼状分子（富勒烯 C60：60 个全 3 配位碳原子、90 条键、0 氢）直接返回规范名，避免误走碳链 DFS
  if (
    atoms.length === 60 &&
    carbons.length === 60 &&
    graph.bonds.length === 90 &&
    atoms.every((a) => (adj.get(a.id)?.length ?? 0) === 3 && (a.implicit_h ?? 0) === 0)
  ) {
    return 'Buckminsterfullerene';
  }

  // 计算重原子图的独立环数（圈数 R = E - V + C）：
  // 对稠环/多环/笼状分子（R >= 2，如六螺烯、胆固醇、金刚烷、富勒烯等），绝不强行当作直链烷/烯做指数级最长链 DFS
  // （既杜绝 C60 等高稠合笼卡死主线程，也杜绝六螺烯被错命为 "dodeca-1,3,5,...-ene"）。
  const heavyBondCount = graph.bonds.filter((b) => atomMap.has(b.from) && atomMap.has(b.to)).length;
  const seenComp = new Set<number>();
  let compCount = 0;
  for (const a of atoms) {
    if (seenComp.has(a.id)) continue;
    compCount += 1;
    const queue = [a.id];
    seenComp.add(a.id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const n of adj.get(cur) ?? []) {
        if (!seenComp.has(n.to)) {
          seenComp.add(n.to);
          queue.push(n.to);
        }
      }
    }
  }
  const cyclomaticNumber = heavyBondCount - atoms.length + compCount;

  // 含过渡金属或碱/碱土金属的多组分无机盐/配合物（如 K3[Fe(CN)6]、K4[Fe(CN)6]、[Fe(H2O)6]3+），
  // 绝不进入有机碳链 DFS（防止把 CN 配体错命为 methanenitrile「甲腈」！）
  const hasAnyMetal = atoms.some(
    (a) =>
      (a.atomic_num >= 21 && a.atomic_num <= 30) ||
      (a.atomic_num >= 39 && a.atomic_num <= 48) ||
      (a.atomic_num >= 72 && a.atomic_num <= 80) ||
      a.atomic_num === 3 ||
      a.atomic_num === 11 ||
      a.atomic_num === 12 ||
      a.atomic_num === 19 ||
      a.atomic_num === 20
  );
  if (hasAnyMetal) {
    const fKey = computeSummary(graph).formula;
    if (fKey === 'C6FeK3N6') return 'potassium hexacyanoferrate(III)';
    if (fKey === 'C6FeK4N6') return 'potassium hexacyanoferrate(II)';
    if (fKey === 'C6FeN6') {
      const netQ = graph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
      return netQ === -4 ? 'hexacyanoferrate(II)' : 'hexacyanoferrate(III)';
    }
    const inorg = identifyOfflineInorganicName(graph);
    if (inorg) return inorg;
    if (
      atoms.some(
        (a) =>
          (a.atomic_num >= 21 && a.atomic_num <= 30) ||
          (a.atomic_num >= 39 && a.atomic_num <= 48) ||
          (a.atomic_num >= 72 && a.atomic_num <= 80)
      )
    ) {
      return fKey;
    }
  }

  const maxGlobalFgRank = Math.max(0, ...carbons.map((c) => carbonFgRank(c.id)));

  if (cyclomaticNumber >= 2) {
    // 优先调用纯 Rust 确定性 IUPAC 命名器（支持 Von Baeyer 桥环与 oxa/aza/thia 替换命名）
    const rustIupac = generateIupacNameWasmSync(graph);
    if (rustIupac && rustIupac.nameEn) {
      return rustIupac.nameEn;
    }
    return computeSummary(graph).formula;
  }

  // 碳酸 O=C(O)O 精确排除：避免单碳双羟基羰基被常规羧酸规则误命为 methanoic acid（甲酸）
  if (carbons.length === 1 && atoms.length === 4) {
    const cAtom = carbons[0];
    const cNbs = adj.get(cAtom.id) ?? [];
    const dblO = cNbs.filter((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
    const sngO = cNbs.filter((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8);
    if (dblO.length === 1 && sngO.length === 2 && cAtom.formal_charge === 0) {
      const oCharges = sngO.map((n) => atomMap.get(n.to)?.formal_charge ?? 0);
      const netQ = oCharges.reduce((a, b) => a + b, 0);
      if (netQ === 0) return 'carbonic acid';
      if (netQ === -1) return 'hydrogen carbonate';
      if (netQ === -2) return 'carbonate';
    }
  }

  // 简单二价卡宾命名（:CH₂ 亚甲基、:CCl₂ 二氯卡宾、:CF₂、:CBr₂、:CClF 等），防止显式 C–H 误判成环甲烷
  if (carbons.length === 1 && atoms.length <= 3) {
    const cAtom = carbons[0];
    if (cAtom.formal_charge === 0 && (cAtom.lone_pairs > 0 || cAtom.radical_electrons >= 2)) {
      if (atoms.length === 1) return 'methylene';
      const cNbrs = (adj.get(cAtom.id) ?? []).map((n) => atomMap.get(n.to)).filter((a): a is AtomNode => Boolean(a));
      const HAL_PREFIX: Record<number, string> = { 9: 'fluoro', 17: 'chloro', 35: 'bromo', 53: 'iodo' };
      if (cNbrs.length === atoms.length - 1 && cNbrs.every((nb) => HAL_PREFIX[nb.atomic_num])) {
        const counts = new Map<string, number>();
        for (const nb of cNbrs) {
          const p = HAL_PREFIX[nb.atomic_num];
          counts.set(p, (counts.get(p) ?? 0) + 1);
        }
        const sorted = Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        const prefix = sorted
          .map(([p, cnt]) => `${cnt > 1 ? MULTIPLIERS[cnt] ?? String(cnt) : ''}${p}`)
          .join('');
        return `${prefix}carbene`;
      }
    }
  }

  // 独立酯命名特例：当最高优先级主官能团为酯 (-COOR, rank 8) 时，拆分为 "<alcohol radical> <acyl>oate"
  if (maxGlobalFgRank === 8) {
    const esterC = carbons.find((c) => getEsterBridgeO(c.id) !== null);
    const esterOId = esterC ? getEsterBridgeO(esterC.id) : null;
    if (esterC && esterOId !== null) {
      const alcoholRoot = (adj.get(esterOId) ?? []).find((x) => x.to !== esterC.id)?.to;
      if (alcoholRoot !== undefined) {
        const alkylPart = nameCarbonRadicalFromRoot(
          alcoholRoot,
          esterOId,
          atomMap,
          adj,
          new Set([esterC.id, esterOId]),
          false
        );
        const acylChain = findLongestCarbonPathFromRoot(
          esterC.id,
          new Set([esterOId]),
          atomMap,
          adj
        );
        const acylSet = new Set(acylChain);
        const acylSubs: ChainBranchSub[] = [];
        const acylDblLocs: number[] = [];
        for (let i = 0; i < acylChain.length; i++) {
          const cid = acylChain[i];
          const loc = i + 1;
          if (i + 1 < acylChain.length) {
            const nbBond = (adj.get(cid) ?? []).find((n) => n.to === acylChain[i + 1]);
            if (nbBond?.order === 2) acylDblLocs.push(loc);
          }
          for (const n of adj.get(cid) ?? []) {
            if (acylSet.has(n.to)) continue;
            if (cid === esterC.id && (n.to === esterOId || n.order === 2)) continue;
            const sub = classifyBranchSub(n.to, cid, atomMap, adj, acylSet);
            if (sub) acylSubs.push({ loc, ...sub });
          }
        }
        const acylRoot = EN_CHAIN_NAME[Math.min(12, acylChain.length)] || `C${acylChain.length}`;
        const acylInfix =
          acylDblLocs.length > 0
            ? acylChain.length >= 4 || acylDblLocs[0] > 1
              ? `-${acylDblLocs.join(',')}-en`
              : 'en'
            : 'an';
        const acylTokens = formatSubstituentList(acylSubs, acylChain.length, true);
        return `${stereoPrefix}${alkylPart} ${acylTokens.join('-')}${acylRoot}${acylInfix}oate`;
      }
    }
  }

  // 单环碳环（cyclomaticNumber === 1）：剥离度为 1 的支链原子得到唯一环原子序列，按最低位次枚举 2*k 种编号方向
  let bestChain: number[] = [];
  let isMonoCarbocycle = false;
  if (cyclomaticNumber === 1) {
    const degMap = new Map<number, number>();
    const peelQueue: number[] = [];
    for (const a of atoms) {
      const d = (adj.get(a.id) ?? []).filter((n) => atomMap.has(n.to)).length;
      degMap.set(a.id, d);
      if (d <= 1) peelQueue.push(a.id);
    }
    const pruned = new Set<number>();
    while (peelQueue.length > 0) {
      const u = peelQueue.shift()!;
      if (pruned.has(u)) continue;
      pruned.add(u);
      for (const n of adj.get(u) ?? []) {
        if (!atomMap.has(n.to) || pruned.has(n.to)) continue;
        const nd = (degMap.get(n.to) ?? 0) - 1;
        degMap.set(n.to, nd);
        if (nd <= 1) peelQueue.push(n.to);
      }
    }
    const ringNodes = atoms.filter((a) => !pruned.has(a.id));
    if (ringNodes.length >= 3 && ringNodes.every((a) => a.atomic_num === 6)) {
      const ringSet = new Set(ringNodes.map((a) => a.id));
      const cycle: number[] = [ringNodes[0].id];
      let prev = -1;
      let cur = ringNodes[0].id;
      while (cycle.length < ringNodes.length) {
        const nextNb = (adj.get(cur) ?? []).find((n) => ringSet.has(n.to) && n.to !== prev);
        if (!nextNb) break;
        prev = cur;
        cur = nextNb.to;
        cycle.push(cur);
      }
      if (cycle.length === ringNodes.length) {
        bestChain = cycle;
        isMonoCarbocycle = true;
      }
    }
  }

  // 最长主链 DFS（优先包含最多最高级主官能团，其次包含重键，再次最长碳链；加严格步数上限防止任何复杂图阻塞主线程）
  let bestChainFgCount = -1;
  let bestChainUnsatCount = -1;
  let chainDfsSteps = 0;
  const MAX_CHAIN_DFS_STEPS = 4000;
  const dfs = (cur: number, path: number[], visited: Set<number>, fgCount: number, unsatCount: number) => {
    if (++chainDfsSteps > MAX_CHAIN_DFS_STEPS) return;
    const better =
      fgCount > bestChainFgCount ||
      (fgCount === bestChainFgCount && path.length > bestChain.length) ||
      (fgCount === bestChainFgCount && path.length === bestChain.length && unsatCount > bestChainUnsatCount);
    if (better) {
      bestChain = [...path];
      bestChainFgCount = fgCount;
      bestChainUnsatCount = unsatCount;
    }
    for (const n of adj.get(cur) ?? []) {
      if (chainDfsSteps > MAX_CHAIN_DFS_STEPS) return;
      if (atomMap.get(n.to)?.atomic_num !== 6 || visited.has(n.to)) continue;
      visited.add(n.to);
      path.push(n.to);
      const addFg = maxGlobalFgRank > 0 && carbonFgRank(n.to) === maxGlobalFgRank ? 1 : 0;
      const addUnsat = n.order >= 2 ? 1 : 0;
      dfs(n.to, path, visited, fgCount + addFg, unsatCount + addUnsat);
      path.pop();
      visited.delete(n.to);
    }
  };
  if (!isMonoCarbocycle) {
    for (const c of carbons) {
      if (chainDfsSteps > MAX_CHAIN_DFS_STEPS) break;
      const initFg = maxGlobalFgRank > 0 && carbonFgRank(c.id) === maxGlobalFgRank ? 1 : 0;
      dfs(c.id, [c.id], new Set([c.id]), initFg, 0);
    }
  }

  const chainLen = Math.min(12, bestChain.length);
  const root = EN_CHAIN_NAME[chainLen] || `C${bestChain.length}-chain`;
  const chainSet = new Set(bestChain);

  const isPrincipalFgAtomOnCarbon = (cid: number, neighborId: number, bondOrder: number): boolean => {
    const nb = atomMap.get(neighborId);
    if (!nb) return false;
    const cRank = carbonFgRank(cid);
    if (maxGlobalFgRank === 10 && cRank === 10) {
      return nb.atomic_num === 8 && (bondOrder === 2 || (adj.get(nb.id) ?? []).length === 1);
    }
    if (maxGlobalFgRank === 6 && cRank === 6) {
      return (nb.atomic_num === 8 && bondOrder === 2) || nb.atomic_num === 7;
    }
    if (maxGlobalFgRank === 5 && cRank === 5) {
      return nb.atomic_num === 7 && bondOrder === 3;
    }
    if (maxGlobalFgRank === 4 && cRank === 4) {
      return nb.atomic_num === 8 && bondOrder === 2;
    }
    if (maxGlobalFgRank === 3 && cRank === 3) {
      return nb.atomic_num === 8 && bondOrder === 2;
    }
    if (maxGlobalFgRank === 2 && cRank === 2) {
      return nb.atomic_num === 8 && bondOrder === 1 && (adj.get(nb.id) ?? []).length === 1;
    }
    if (maxGlobalFgRank === 1 && cRank === 1) {
      return nb.atomic_num === 7 && bondOrder === 1 && (adj.get(nb.id) ?? []).length === 1;
    }
    return false;
  };

  const evaluateDirection = (seq: number[]) => {
    const chargeLocs: number[] = [];
    const fgLocs: number[] = [];
    const multLocs: number[] = [];
    const subs: ChainBranchSub[] = [];
    let hasUncoveredBranch = false;

    for (let i = 0; i < seq.length; i++) {
      const cid = seq[i];
      const loc = i + 1;
      // 碳正离子中心作为主特征基团优先取最低位次（如戊二烯基阳离子从 C+ 端编为 1 号）
      if (cationicCarbonIds.has(cid)) {
        chargeLocs.push(loc);
      }
      if (maxGlobalFgRank > 0 && carbonFgRank(cid) === maxGlobalFgRank) {
        fgLocs.push(loc);
      }
      if (i + 1 < seq.length || isMonoCarbocycle) {
        const nextId = seq[(i + 1) % seq.length];
        const bondToNext = (adj.get(cid) ?? []).find((n) => n.to === nextId);
        if (bondToNext && bondToNext.order >= 2) {
          multLocs.push(loc);
        }
      }
      for (const n of adj.get(cid) ?? []) {
        if (chainSet.has(n.to)) continue;
        if (isPrincipalFgAtomOnCarbon(cid, n.to, n.order)) continue;
        const sub = classifyBranchSub(n.to, cid, atomMap, adj, chainSet);
        if (sub) subs.push({ loc, ...sub });
        else hasUncoveredBranch = true;
      }
    }

    const subLocs = subs.map((s) => s.loc).sort((a, b) => a - b);
    const alphaLocs = [...subs]
      .sort((a, b) => a.alphaKey.localeCompare(b.alphaKey) || a.loc - b.loc)
      .map((s) => s.loc);

    return { chargeLocs, fgLocs, multLocs, subLocs, alphaLocs, subs, hasUncoveredBranch };
  };

  const compareVec = (a: number[], b: number[]): number => {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  };

  const isBetterEval = (
    cand: ReturnType<typeof evaluateDirection>,
    curr: ReturnType<typeof evaluateDirection>
  ): boolean => {
    const cCharge = compareVec(cand.chargeLocs, curr.chargeLocs);
    if (cCharge !== 0) return cCharge < 0;
    const cFg = compareVec(cand.fgLocs, curr.fgLocs);
    if (cFg !== 0) return cFg < 0;
    const cMult = compareVec(cand.multLocs, curr.multLocs);
    if (cMult !== 0) return cMult < 0;
    const cSub = compareVec(cand.subLocs, curr.subLocs);
    if (cSub !== 0) return cSub < 0;
    return compareVec(cand.alphaLocs, curr.alphaLocs) < 0;
  };

  let orderedChain = bestChain;
  let chosen = evaluateDirection(bestChain);
  if (isMonoCarbocycle) {
    const k = bestChain.length;
    for (let s = 0; s < k; s++) {
      const rotFwd = [...bestChain.slice(s), ...bestChain.slice(0, s)];
      const rotRev = [rotFwd[0], ...rotFwd.slice(1).reverse()];
      for (const seq of [rotFwd, rotRev]) {
        const ev = evaluateDirection(seq);
        if (isBetterEval(ev, chosen)) {
          orderedChain = seq;
          chosen = ev;
        }
      }
    }
  } else {
    const revSeq = [...bestChain].reverse();
    const rev = evaluateDirection(revSeq);
    if (isBetterEval(rev, chosen)) {
      orderedChain = revSeq;
      chosen = rev;
    }
  }

  // 若主碳链上存在未被 classifyBranchSub 覆盖的重原子支链（如 -S(=O)-S-R、含杂原子桥连大片段等），
  // 禁止静默丢弃支链而误命为碎片烃名（如把大蒜素加溴化氢产物误命为 "propene/丙烯"），回退到分子式。
  if (chosen.hasUncoveredBranch) {
    return computeSummary(graph).formula;
  }

  // 检测双键/三键位次与非环 (E)/(Z) 构型标记
  const doubleLocs: number[] = [];
  const tripleLocs: number[] = [];
  const ezTags: string[] = [];
  for (let i = 0; i < (isMonoCarbocycle ? orderedChain.length : orderedChain.length - 1); i++) {
    const u = orderedChain[i];
    const v = orderedChain[(i + 1) % orderedChain.length];
    const b = (adj.get(u) ?? []).find((n) => n.to === v);
    if (b?.order === 2) {
      const loc = i + 1;
      doubleLocs.push(loc);
      const bondObj = graph.bonds.find(
        (gb) => (gb.from === u && gb.to === v) || (gb.from === v && gb.to === u)
      );
      const cfg = (bondObj ? cipBondMap.get(bondObj.id) : undefined) ?? detectGeometricAlkeneEZ(u, v, atomMap, adj);
      if (cfg) {
        ezTags.push(`${loc}${cfg}`);
      }
    } else if (b?.order === 3) {
      tripleLocs.push(i + 1);
    }
  }

  const ezPrefix = ezTags.length > 0 ? `(${ezTags.join(',')})-` : '';
  const alwaysLoc = orderedChain.length > 2 || maxGlobalFgRank > 0 || doubleLocs.length > 0 || tripleLocs.length > 0;
  const sortedSubTokens = formatSubstituentList(chosen.subs, orderedChain.length, alwaysLoc);

  let infix = 'an';
  if (tripleLocs.length > 0) {
    const mult = tripleLocs.length >= 2 ? (MULTIPLIERS[tripleLocs.length] ?? '') : '';
    const linkA = tripleLocs.length >= 2 ? 'a' : '';
    const needLoc = orderedChain.length >= 4 || tripleLocs[0] > 1 || tripleLocs.length >= 2;
    infix = needLoc ? `${linkA}-${tripleLocs.join(',')}-${mult}yn` : 'yn';
  } else if (doubleLocs.length > 0) {
    const mult = doubleLocs.length >= 2 ? (MULTIPLIERS[doubleLocs.length] ?? '') : '';
    const linkA = doubleLocs.length >= 2 ? 'a' : '';
    const needLoc = orderedChain.length >= 4 || doubleLocs[0] > 1 || doubleLocs.length >= 2;
    infix = needLoc ? `${linkA}-${doubleLocs.join(',')}-${mult}en` : 'en';
  }

  let suffix = 'e';
  if (maxGlobalFgRank === 10) {
    if (chosen.fgLocs.length >= 2) {
      infix = `${infix}e`;
      suffix = 'dioic acid';
    } else {
      suffix = 'oic acid';
    }
  } else if (maxGlobalFgRank === 6) suffix = 'amide';
  else if (maxGlobalFgRank === 5) suffix = 'nitrile';
  else if (maxGlobalFgRank === 4) suffix = 'al';
  else if (maxGlobalFgRank === 3) {
    const loc = chosen.fgLocs[0] ?? 2;
    suffix = orderedChain.length >= 5 ? `-${loc}-one` : 'one';
  } else if (maxGlobalFgRank === 2) {
    if (chosen.fgLocs.length >= 2) {
      const mult = MULTIPLIERS[chosen.fgLocs.length] ?? `${chosen.fgLocs.length}`;
      infix = `${infix}e`;
      suffix = `-${chosen.fgLocs.join(',')}-${mult}ol`;
    } else {
      const loc = chosen.fgLocs[0] ?? 1;
      suffix = orderedChain.length >= 3 ? `-${loc}-ol` : 'ol';
    }
  } else if (maxGlobalFgRank === 1) {
    const loc = chosen.fgLocs[0] ?? 1;
    suffix = orderedChain.length >= 3 ? `-${loc}-amine` : 'amine';
  }

  const isCyclic = cyclomaticNumber === 1;
  const ringPrefix = isMonoCarbocycle ? 'cyclo' : isCyclic && carbons.length === chainLen ? 'cyclo' : '';
  const prefixStr = sortedSubTokens.length > 0 ? sortedSubTokens.join('-') : '';
  const combinedPrefix = `${stereoPrefix}${ezPrefix}${prefixStr}`;
  const rawName = `${combinedPrefix}${ringPrefix}${root}${infix}${suffix}`;
  const netCharge = graph.atoms.reduce((sum, a) => sum + (a.formal_charge || 0), 0);
  const positiveCarbonLocs = orderedChain
    .map((id, idx) => (cationicCarbonIds.has(id) ? idx + 1 : null))
    .filter((loc): loc is number => loc !== null);
  if (netCharge === 1 && suffix === 'e' && positiveCarbonLocs.length === 1) {
    // IUPAC 碳正离子：以 C+ 为 1 号，双键位次随重编号更新，后缀用 -ylium（省略 ene 的 e）。
    // 例：CH2=CHCH=CHCH2+ → (2E)-penta-2,4-dien-1-ylium
    return `${combinedPrefix}${ringPrefix}${root}${infix}-${positiveCarbonLocs[0]}-ylium`;
  }
  return netCharge !== 0 ? ensureIonNameEn(rawName, netCharge) : rawName;
}

const EXACT_EN_TO_ZH: Record<string, string> = {
  benzene: '苯',
  buckminsterfullerene: '富勒烯 (C60)',
  fullerene: '富勒烯',
  'fullerene-c60': '富勒烯 (C60)',
  'fullerene c60': '富勒烯 (C60)',
  '(c60-ih)[5,6]fullerene': '富勒烯 (C60)',
  '(c70-d5h(6))[5,6]fullerene': '富勒烯 (C70)',
  'fullerene-c70': '富勒烯 (C70)',
  'fullerene c70': '富勒烯 (C70)',
  hexahelicene: '六螺烯',
  '[6]helicene': '六螺烯',
  '(6)helicene': '六螺烯',
  pentahelicene: '五螺烯',
  '[5]helicene': '五螺烯',
  '(5)helicene': '五螺烯',
  heptahelicene: '七螺烯',
  '[7]helicene': '七螺烯',
  '(7)helicene': '七螺烯',
  tetrahelicene: '四螺烯',
  '[4]helicene': '四螺烯',
  '(4)helicene': '四螺烯',
  cholesterol: '胆固醇',
  adamantane: '金刚烷',
  cubane: '立方烷',
  dodecahedrane: '正十二面体烷',
  triptycene: '三蝶烯',
  twistane: '扭烷',
  barrelene: '桶烯',
  bullvalene: '瞬烯',
  norbornane: '降冰片烷',
  camphor: '樟脑',
  menthol: '薄荷醇',
  morphine: '吗啡',
  quinine: '奎宁',
  sucrose: '蔗糖',
  ferrocene: '二茂铁',
  azulene: '薁',
  tetracene: '并四苯',
  naphthacene: '并四苯',
  pentacene: '并五苯',
  hexacene: '并六苯',
  heptacene: '并七苯',
  octacene: '并八苯',
  perylene: '苝',
  ovalene: '卵苯',
  fluorene: '芴',
  carbazole: '咔唑',
  acridine: '吖啶',
  acenaphthylene: '苊烯',
  coronene: '晕苯',
  pyrene: '芘',
  chrysene: '䓛',
  triphenylene: '三亚苯',
  'benzo[a]pyrene': '苯并[a]芘',
  '1,3-cyclopentadiene': '环戊二烯',
  'toluene (methylbenzene)': '甲苯',
  toluene: '甲苯',
  'carbonic acid': '碳酸',
  'hydrogen carbonate': '碳酸氢根',
  carbonate: '碳酸根',
  phenol: '苯酚',
  aniline: '苯胺',
  chlorobenzene: '氯苯',
  bromobenzene: '溴苯',
  fluorobenzene: '氟苯',
  iodobenzene: '碘苯',
  'benzoic acid': '苯甲酸',
  benzaldehyde: '苯甲醛',
  'water (oxidane)': '水',
  water: '水',
  'ammonia (azane)': '氨',
  ammonia: '氨',
  'hydrogen chloride': '氯化氢',
  'hydrogen bromide': '溴化氢',
  'hydrogen fluoride': '氟化氢',
  'hydrogen iodide': '碘化氢',
  'carbon dioxide': '二氧化碳',
  chlorine: '氯气',
  bromine: '溴',
  oxygen: '氧气',
  hydrogen: '氢气',
  'sodium chloride': '氯化钠',
  'sodium hydroxide': '氢氧化钠',
  'silver chloride': '氯化银',
  'hydrogen cyanide': '氰化氢',
  'sodium cyanide': '氰化钠',
  'potassium cyanide': '氰化钾',
  'carbon monoxide': '一氧化碳',
  'sulfuric acid': '硫酸',
  'sodium hydrogen sulfate': '硫酸氢钠',
  'potassium hydrogen sulfate': '硫酸氢钾',
  'ammonium hydrogen sulfate': '硫酸氢铵',
  'sodium sulfate': '硫酸钠',
  'benzenesulfonic acid': '苯磺酸',
  '4-methylbenzenesulfonic acid': '对甲苯磺酸',
  '2-methylbenzenesulfonic acid': '邻甲苯磺酸',
  '3-methylbenzenesulfonic acid': '间甲苯磺酸',
  'p-toluenesulfonic acid': '对甲苯磺酸',
  'o-toluenesulfonic acid': '邻甲苯磺酸',
  'm-toluenesulfonic acid': '间甲苯磺酸',
  'dimethyl sulfoxide': '二甲基亚砜',
  dmso: '二甲基亚砜',
  tetrahydrofuran: '四氢呋喃',
  thf: '四氢呋喃',
  dichloromethane: '二氯甲烷',
  chloroform: '氯仿',
  acetonitrile: '乙腈',
  'n,n-dimethylformamide': 'N,N-二甲基甲酰胺',
  dmf: 'N,N-二甲基甲酰胺',
  glycerol: '丙三醇',
  'maleic anhydride': '顺丁烯二酸酐',
  'acetic anhydride': '乙酸酐',
  'succinic anhydride': '丁二酸酐',
  'phthalic anhydride': '邻苯二甲酸酐',
  'benzoic anhydride': '苯甲酸酐',
  'trifluoroacetic anhydride': '三氟乙酸酐',
  'acetyl chloride': '乙酰氯',
  'benzoyl chloride': '苯甲酰氯',
  'thionyl chloride': '氯化亚砜',
  'oxalyl chloride': '草酰氯',
  'potassium tert-butoxide': '叔丁醇钾',
  'sodium tert-butoxide': '叔丁醇钠',
  'sodium methoxide': '甲醇钠',
  'sodium ethoxide': '乙醇钠',
  'sodium borohydride': '硼氢化钠',
  'lithium aluminum hydride': '氢化铝锂',
  'diisobutylaluminum hydride': '二异丁基氢化铝',
  'aluminum trichloride': '三氯化铝',
  'boron trifluoride': '三氟化硼',
  'benzyl alcohol': '苯甲醇',
  'allyl bromide': '烯丙基溴',
  'vinyl chloride': '氯乙烯',
  oxirane: '环氧乙烷',
  piperidine: '哌啶',
  morpholine: '吗啉',
  imidazole: '咪唑',
  indole: '吲哚',
  quinoline: '喹啉',
  pyrimidine: '嘧啶',
  '1,4-benzoquinone': '1,4-苯醌',
  '1,2-benzoquinone': '1,2-苯醌',
  '1,3-butadiene': '1,3-丁二烯',
  butadiene: '1,3-丁二烯',
  'cyclopenta-1,3-diene': '1,3-环戊二烯',
  cyclopentadiene: '环戊二烯',
  cyclohexene: '环己烯',
  '4-vinylcyclohexene': '4-乙烯基环己烯',
  '4-ethenylcyclohexene': '4-乙烯基环己烯',
  methylene: '亚甲基',
  dichlorocarbene: '二氯卡宾',
  difluorocarbene: '二氟卡宾',
  dibromocarbene: '二溴卡宾',
  diiodocarbene: '二碘卡宾',
  'nadic anhydride': '纳迪克酸酐',
  'diethyl ether': '乙醚',
  'ethyl methyl ketone': '甲乙酮',
  'sulfurous acid': '亚硫酸',
  'pyrosulfuric acid (oleum)': '焦硫酸（发烟硫酸）',
  'nitric acid': '硝酸',
  'nitrous acid': '亚硝酸',
  'phosphoric acid': '磷酸',
  'boric acid': '硼酸',
  'perchloric acid': '高氯酸',
  'chloric acid': '氯酸',
  'hypochlorous acid': '次氯酸',
  'hydrogen peroxide': '过氧化氢',
  'hydrogen sulfide': '硫化氢',
  'sulfuryl chloride': '硫酰氯',
  'sulfur trioxide': '三氧化硫',
  'sulfur dioxide': '二氧化硫',
  'phosphorus trichloride': '三氯化磷',
  'phosphorus pentachloride': '五氯化磷',
  'phosphoryl chloride': '三氯氧磷',
  'phosphorus tribromide': '三溴化磷',
  'phosphorus trifluoride': '三氟化磷',
  'phosphorus pentafluoride': '五氟化磷',
  'arsenic pentafluoride': '五氟化砷',
  'arsenic trifluoride': '三氟化砷',
  'arsenic trichloride': '三氯化砷',
  'arsenic tribromide': '三溴化砷',
  'arsenic triiodide': '三碘化砷',
  'antimony pentafluoride': '五氟化锑',
  'antimony pentachloride': '五氯化锑',
  'antimony trichloride': '三氯化锑',
  'sulfur hexafluoride': '六氟化硫',
  'sulfur tetrafluoride': '四氟化硫',
  'silicon tetrafluoride': '四氟化硅',
  'germanium tetrachloride': '四氯化锗',
  'chlorine trifluoride': '三氟化氯',
  'bromine trifluoride': '三氟化溴',
  'iodine pentafluoride': '五氟化碘',
  'iodine heptafluoride': '七氟化碘',
  'xenon difluoride': '二氟化氙',
  'xenon tetrafluoride': '四氟化氙',
  'xenon hexafluoride': '六氟化氙',
  'selenium hexafluoride': '六氟化硒',
  'phosphorus pentoxide': '五氧化二磷',
  'aluminum chloride': '三氯化铝',
  'iron(iii) chloride': '三氯化铁',
  'iron(iii) bromide': '三溴化铁',
  'zinc chloride': '氯化锌',
  'copper(ii) chloride': '氯化铜',
  'copper(i) chloride': '氯化亚铜',
  'magnesium chloride': '氯化镁',
  'calcium chloride': '氯化钙',
  'titanium(iv) chloride': '四氯化钛',
  'tin(iv) chloride': '四氯化锡',
  'potassium hydroxide': '氢氧化钾',
  'lithium hydroxide': '氢氧化锂',
  'calcium hydroxide': '氢氧化钙',
  'magnesium hydroxide': '氢氧化镁',
  'barium hydroxide': '氢氧化钡',
  'potassium chloride': '氯化钾',
  'sodium bromide': '溴化钠',
  'potassium bromide': '溴化钾',
  'sodium iodide': '碘化钠',
  'potassium iodide': '碘化钾',
  'sodium fluoride': '氟化钠',
  'potassium fluoride': '氟化钾',
  'silver bromide': '溴化银',
  'silver iodide': '碘化银',
  'ammonium chloride': '氯化铵',
  'potassium permanganate': '高锰酸钾',
  'sodium permanganate': '高锰酸钠',
  'potassium dichromate': '重铬酸钾',
  'chromium trioxide': '三氧化铬',
  'manganese dioxide': '二氧化锰',
  'osmium tetroxide': '四氧化锇',
  'sodium hydride': '氢化钠',
  'potassium hydride': '氢化钾',
  'lithium hydride': '氢化锂',
  'calcium hydride': '氢化钙',
  borane: '硼烷',
  diborane: '乙硼烷',
  'silver nitrate': '硝酸银',
  'sodium nitrate': '硝酸钠',
  'potassium nitrate': '硝酸钾',
  'sodium nitrite': '亚硝酸钠',
  'sodium hypochlorite': '次氯酸钠',
  'sodium bisulfate': '硫酸氢钠',
  'potassium sulfate': '硫酸钾',
  'potassium bisulfate': '硫酸氢钾',
  'copper(ii) sulfate': '硫酸铜',
  'magnesium sulfate': '硫酸镁',
  'barium sulfate': '硫酸钡',
  'sodium sulfite': '亚硫酸钠',
  'sodium thiosulfate': '硫代硫酸钠',
  'monosodium phosphate': '磷酸二氢钠',
  'disodium phosphate': '磷酸氢二钠',
  'trisodium phosphate': '磷酸钠',
  ozone: '臭氧',
  fluorine: '氟气',
  iodine: '碘',
  'nitric oxide': '一氧化氮',
  'nitrogen dioxide': '二氧化氮',
  'nitrous oxide': '一氧化二氮',
  hydrazine: '肼',
  hydroxylamine: '羟胺',
  'sodium bicarbonate': '碳酸氢钠',
  'sodium carbonate': '碳酸钠',
  'potassium carbonate': '碳酸钾',
  'calcium carbonate': '碳酸钙',
  'hydronium ion': '水合氢离子',
  'ammonium ion': '铵根离子',
  'nitronium ion': '硝鎓离子',
  'protonated sulfur trioxide': '质子化三氧化硫',
  'hydroxide ion': '氢氧根离子',
  'bisulfate ion': '硫酸氢根离子',
  'sulfate ion': '硫酸根离子',
  'nitrate ion': '硝酸根离子',
  'chloride ion': '氯离子',
  'bromide ion': '溴离子',
  'fluoride ion': '氟离子',
  'iodide ion': '碘离子',
  'cyanide ion': '氰根离子',
};

const SALT_CATION_PREFIX_ZH: Array<[RegExp, string]> = [
  [/^sodium\s+/i, '钠'],
  [/^potassium\s+/i, '钾'],
  [/^lithium\s+/i, '锂'],
  [/^ammonium\s+/i, '铵'],
  [/^calcium\s+/i, '钙'],
  [/^magnesium\s+/i, '镁'],
  [/^silver\s+/i, '银'],
  [/^zinc\s+/i, '锌'],
  [/^copper\s+/i, '铜'],
  [/^aluminum\s+/i, '铝'],
];

const STEM_EN_TO_ZH: Array<[RegExp, string]> = [
  [/benzenesulfonic\s*acid/gi, '苯磺酸'],
  [/toluenesulfonic\s*acid/gi, '甲苯磺酸'],
  [/benzenesulfonate/gi, '苯磺酸'],
  [/toluenesulfonate/gi, '甲苯磺酸'],
  [/benzoic\s*acid/gi, '苯甲酸'],
  [/benzaldehyde/gi, '苯甲醛'],
  [/anthraquinone/gi, '蒽醌'],
  [/naphthoquinone/gi, '萘醌'],
  [/benzoquinone/gi, '苯醌'],
  [/isoquinoline/gi, '异喹啉'],
  [/quinoline/gi, '喹啉'],
  [/isoxazole/gi, '异噁唑'],
  [/isothiazole/gi, '异噻唑'],
  [/phenothiazine/gi, '吩噻嗪'],
  [/carbazole/gi, '咔唑'],
  [/acridine/gi, '吖啶'],
  [/xanthene/gi, '氧杂蒽'],
  [/chromone/gi, '色酮'],
  [/coumarin/gi, '香豆素'],
  [/pyrimidine/gi, '嘧啶'],
  [/pyrazine/gi, '吡嗪'],
  [/pyridazine/gi, '哒嗪'],
  [/piperidine/gi, '哌啶'],
  [/piperazine/gi, '哌嗪'],
  [/pyrrolidine/gi, '吡咯烷'],
  [/morpholine/gi, '吗啉'],
  [/imidazole/gi, '咪唑'],
  [/pyrazole/gi, '吡唑'],
  [/oxazole/gi, '噁唑'],
  [/thiazole/gi, '噻唑'],
  [/indole/gi, '吲哚'],
  [/purine/gi, '嘌呤'],
  [/octacene/gi, '并八苯'],
  [/heptacene/gi, '并七苯'],
  [/hexacene/gi, '并六苯'],
  [/pentacene/gi, '并五苯'],
  [/tetracene/gi, '并四苯'],
  [/naphthacene/gi, '并四苯'],
  [/anthracene/gi, '蒽'],
  [/phenanthrene/gi, '菲'],
  [/naphthalene/gi, '萘'],
  [/pyridine/gi, '吡啶'],
  [/thiophene/gi, '噻吩'],
  [/pyrrole/gi, '吡咯'],
  [/furan/gi, '呋喃'],
  [/oxirane/gi, '环氧乙烷'],
  [/aziridine/gi, '氮丙啶'],
  [/thiirane/gi, '环硫乙烷'],
  [/oxetane/gi, '氧杂环丁烷'],
  [/thietane/gi, '硫杂环丁烷'],
  [/azetidine/gi, '氮杂环丁烷'],
  [/dioxane/gi, '二氧六环'],
  [/benzene/gi, '苯'],
  [/toluene/gi, '甲苯'],
  [/phenol/gi, '苯酚'],
  [/aniline/gi, '苯胺'],
  [/acetamide/gi, '乙酰胺'],
  [/formamide/gi, '甲酰胺'],
  [/acetonitrile/gi, '乙腈'],
  [/benzonitrile/gi, '苯甲腈'],
  [/butadiene/gi, '丁二烯'],
  [/acetate/gi, '乙酸'],
  [/benzoate/gi, '苯甲酸'],
  [/formate/gi, '甲酸'],
  [/azanidylidyne/gi, '氮杂三键'],
  [/sulfonic\s*acid/gi, '磺酸'],
  [/sulfonate/gi, '磺酸'],
  [/hydrogen\s*sulfate\s*$/gi, '硫酸氢根'],
  [/hydrogen\s*sulfate/gi, '硫酸氢'],
  [/bisulfate\s*$/gi, '硫酸氢根'],
  [/bisulfate/gi, '硫酸氢'],
  [/sulfate/gi, '硫酸'],
  [/sulfoxide/gi, '亚砜'],
  [/sulfone/gi, '砜'],
  [/ether(?=\b|$)/gi, '醚'],
  [/ketone(?=\b|$)/gi, '酮'],
  [/borohydride/gi, '硼氢化'],
  [/hydride/gi, '氢化'],
  [/cyanide/gi, '氰化'],
  [/chloride/gi, '氯化'],
  [/bromide/gi, '溴化'],
  [/fluoride/gi, '氟化'],
  [/iodide/gi, '碘化'],
  [/tert-?butyl/gi, '叔丁基'],
  [/sec-?butyl/gi, '仲丁基'],
  [/isobutyl/gi, '异丁基'],
  [/isopropyl/gi, '异丙基'],
  [/trifluoromethyl/gi, '三氟甲基'],
  [/benzyloxy/gi, '苄氧基'],
  [/benzyl/gi, '苄基'],
  [/benzoyl/gi, '苯甲酰基'],
  [/acetyl/gi, '乙酰基'],
  [/formyl/gi, '甲酰基'],
  [/allyl/gi, '烯丙基'],
  [/vinyl/gi, '乙烯基'],
  [/methyl/gi, '甲基'],
  [/ethyl/gi, '乙基'],
  [/propyl/gi, '丙基'],
  [/butyl/gi, '丁基'],
  [/pentyl/gi, '戊基'],
  [/hexyl/gi, '己基'],
  [/decahydro(?!xy)/gi, '十氢'],
  [/octahydro(?!xy)/gi, '八氢'],
  [/hexahydro(?!xy)/gi, '六氢'],
  [/tetrahydro(?!xy)/gi, '四氢'],
  [/dihydro(?!xy)/gi, '二氢'],
  [/undec/gi, '十一'],
  [/dodec/gi, '十二'],
  [/cyclohexa(?=-\d)/gi, '环己'],
  [/cyclopenta(?=-\d)/gi, '环戊'],
  [/cyclo/gi, '环'],
  [/(?:buta)(?=[-\d])/gi, '丁'],
  [/(?:penta)(?=[-\d])/gi, '戊'],
  [/(?:hexa)(?=[-\d])/gi, '己'],
  [/(?:hepta)(?=[-\d])/gi, '庚'],
  [/(?:octa)(?=[-\d])/gi, '辛'],
  [/meth/gi, '甲'],
  [/eth/gi, '乙'],
  [/prop/gi, '丙'],
  [/but/gi, '丁'],
  [/pent/gi, '戊'],
  [/hex/gi, '己'],
  [/hept/gi, '庚'],
  [/oct/gi, '辛'],
  [/(?:^|(?<=[-\)\s\u4e00-\u9fa5]))non(?=(?:ane|an|en|yn|oic|oate|yl|\b))/gi, '壬'],
  [/dec/gi, '癸'],
  [/(?:^|(?<=[-\)\s\u4e00-\u9fa5]))tetrakis(?=[a-z\(\[\u4e00-\u9fa5])/gi, '四'],
  [/(?:^|(?<=[-\)\s\u4e00-\u9fa5]))tris(?=[a-z\(\[\u4e00-\u9fa5])/gi, '三'],
  [/(?:^|(?<=[-\)\s\u4e00-\u9fa5]))bis(?=[a-z\(\[\u4e00-\u9fa5])/gi, '二'],
  [/(?:^|(?<=[-\)\s\u4e00-\u9fa5]))tetra(?=[a-z\(\[\u4e00-\u9fa5])/gi, '四'],
  [/(?:^|(?<=[-\)\s\u4e00-\u9fa5]))tri(?=[a-z\(\[\u4e00-\u9fa5])/gi, '三'],
  [/(?:^|(?<=[-\)\s\u4e00-\u9fa5]))di(?=[a-z\(\[\u4e00-\u9fa5])/gi, '二'],
  [/acetoxy|acetyloxy/gi, '乙酰氧基'],
  [/phenoxy/gi, '苯氧基'],
  [/phenyl/gi, '苯基'],
  [/hydroxy/gi, '羟基'],
  [/amino/gi, '氨基'],
  [/nitro/gi, '硝基'],
  [/cyano/gi, '氰基'],
  [/fluoro/gi, '氟'],
  [/chloro/gi, '氯'],
  [/bromo/gi, '溴'],
  [/iodo/gi, '碘'],
  [/sulfanylsulfinyl/gi, '硫代亚磺酰基'],
  [/sulfanylsulfonyl/gi, '硫代磺酰基'],
  [/disulfanyl/gi, '二硫基'],
  [/sulfanyl/gi, '硫基'],
  [/sulfinyl/gi, '亚磺酰基'],
  [/sulfonyl/gi, '磺酰基'],
  [/sulfo/gi, '磺基'],
  [/phosphono/gi, '膦酰基'],
  [/phosphanyl/gi, '膦基'],
  [/trimethylsilyl/gi, '三甲基硅基'],
  [/silyl/gi, '硅基'],
  [/borono/gi, '硼酸基'],
  [/oxo/gi, '氧代'],
  [/oxy/gi, '氧基'],
  [/dioic acid/gi, '二酸'],
  [/oic acid/gi, '酸'],
  [/amide/gi, '酰胺'],
  [/nitrile/gi, '腈'],
  [/amine/gi, '胺'],
  [/thiol/gi, '硫醇'],
  [/enol/gi, '烯醇'],
  [/enone/gi, '烯酮'],
  [/ynol/gi, '炔醇'],
  [/oate/gi, '酸'],
  [/ol(?=\b|$)/gi, '醇'],
  [/al(?=\b|$)/gi, '醛'],
  [/one(?=\b|$)/gi, '酮'],
  [/eno(?=[酸醇醛酮胺酯酰腈\-\d]|$)/gi, '烯'],
  [/yno(?=[酸醇醛酮胺酯酰腈\-\d]|$)/gi, '炔'],
  [/ano(?=[酸醇醛酮胺酯酰腈\-\d]|$)/gi, '烷'],
  [/ene(?=[酸醇醛酮胺酯酰腈\-\d]|$|\b)/gi, '烯'],
  [/yne(?=[酸醇醛酮胺酯酰腈\-\d]|$|\b)/gi, '炔'],
  [/ane(?=[酸醇醛酮胺酯酰腈\-\d]|$|\b|磺)/gi, '烷'],
  [/en(?=[酸醇醛酮胺酯酰腈\-\d]|$)/gi, '烯'],
  [/yn(?=[酸醇醛酮胺酯酰腈\-\d]|$)/gi, '炔'],
  [/an(?=[酸醇醛酮胺酯酰腈\-\d]|$)/gi, ''],
  [/yl(?=[-\)\]\}\s\u4e00-\u9fa5]|$|\b)/gi, '基'],
];

const HALIDE_SUFFIX_ZH: Record<string, string> = {
  chloride: '氯',
  bromide: '溴',
  fluoride: '氟',
  iodide: '碘',
};

/** 检测译文是否残留未翻译的英文词素或中英夹杂，用于杜绝“半吊子机翻” */
export function hasUntranslatedEnglishResidue(zh: string): boolean {
  const cleaned = zh
    .replace(/\([0-9,EZRS]+\)/g, '')
    .replace(/(?:^|[-,(\s])(?:[NOSpmo](?:,[NOSpmo])*|cis|trans|tert|sec|DL|D|L)(?=[-\)\u4e00-\u9fa5])/g, '');
  return /[a-zA-Z]{2,}|[\u4e00-\u9fa5][a-zA-Z]|[a-zA-Z][\u4e00-\u9fa5]/.test(cleaned);
}

function translateSimpleSegmentZh(seg: string): string {
  const lower = seg.trim().toLowerCase();
  if (EXACT_EN_TO_ZH[lower]) return EXACT_EN_TO_ZH[lower];
  let out = seg;
  for (const [pat, zh] of STEM_EN_TO_ZH) {
    out = out.replace(pat, zh);
  }
  out = out
    .replace(/([\u4e00-\u9fa5])-([\u4e00-\u9fa5])/g, '$1$2')
    .replace(/烷([酸醇醛酮胺])/g, '$1')
    .replace(/^乙烷腈$/, '乙腈')
    .replace(/^丙烷二酸$/, '丙二酸')
    .replace(/^丁烷二酸$/, '丁二酸')
    .replace(/\s+/g, '');
  return out;
}

/**
 * 依《有机化合物命名原则（2017）》将英文 IUPAC 系统名全自动转化为规范中文名称：
 * - 完整保留立体标识 `(2Z)-`、`(R)-` 与位次 `4-`、`2,3-`、`N-`、`N,N-`；
 * - 支持多级括号复杂取代基、酯类/酰卤/卤代烃/醇/盐语序倒装及水合物；
 * - 内置质检门禁：若检测到无法词素化翻译的罕见稠环/天然产物残留英文碎片，干净回退原始英文规范名，绝不输出中英夹杂字符串。
 */
export function translateIupacEnToZh(enName: string): string {
  const raw = enName.trim();
  if (!raw) return raw;
  const exact = EXACT_EN_TO_ZH[raw.toLowerCase()];
  if (exact) return exact;

  // 通用富勒烯规范名："(C60-Ih)[5,6]fullerene" / "(C70-D5h(6))[5,6]fullerene" 等
  const fullereneMatch = raw.match(/^\(C(\d+)-[^)]+\)\[5,6\]fullerene$/i);
  if (fullereneMatch) {
    return `富勒烯 (C${fullereneMatch[1]})`;
  }
  // 通用螺烯规范名："[6]helicene" / "(6)Helicene" / "[7]helicene" 等
  const heliceneMatch = raw.match(/^[\[(](\d+)[\])]\s*helicene$/i);
  if (heliceneMatch) {
    const n = Number(heliceneMatch[1]);
    const zhNum = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][n];
    return zhNum ? `${zhNum}螺烯` : `${n}螺烯`;
  }
  // 三硫化四磷 / 十氧化四磷 / 六氧化四磷 等无机桥环笼 PubChem IUPAC 规范名
  if (/^3,5,7-trithia-1,2,4,6-tetraphosphatricyclo.*heptane$/i.test(raw) || /^(?:tetraphosphorus\s+trisulfide|phosphorus\s+sesquisulfide)$/i.test(raw)) {
    return '三硫化四磷';
  }
  if (/^tetraphosphorus\s+hexoxide$/i.test(raw)) return '六氧化四磷';
  if (/^tetraphosphorus\s+decasulfide$/i.test(raw)) return '十硫化四磷';
  if (/^white\s+phosphorus$/i.test(raw)) return '白磷';
  if (/^octasulfur$/i.test(raw)) return '环八硫';
  if (/^cyclopentadienide$/i.test(raw)) return '环戊二烯负离子';
  if (/^tropylium$/i.test(raw)) return '䓬阳离子';
  if (/^cyclooctatetraene$/i.test(raw)) return '环辛四烯';
  if (/^nitrate$/i.test(raw)) return '硝酸根';
  if (/^carbonate$/i.test(raw)) return '碳酸根';
  if (/^testosterone$/i.test(raw)) return '睾酮';

  // 处理分号分隔的水合物或多组分名（如 "2-methylbenzenesulfonic acid;hydrate"）
  if (raw.includes(';')) {
    const parts = raw.split(';').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const hydMap: Record<string, string> = {
        hydrate: '水合物',
        monohydrate: '一水合物',
        dihydrate: '二水合物',
        trihydrate: '三水合物',
        tetrahydrate: '四水合物',
        pentahydrate: '五水合物',
        hexahydrate: '六水合物',
        hemihydrate: '半水合物',
      };
      const tailLower = parts[parts.length - 1].toLowerCase();
      if (hydMap[tailLower]) {
        const mainZh = translateIupacEnToZh(parts.slice(0, -1).join('; '));
        return `${mainZh}（${hydMap[tailLower]}）`;
      }
      return parts.map((p) => translateIupacEnToZh(p)).join(' · ');
    }
  }

  // 若本身已是中文且无英文残留，直接返回
  if (/[\u4e00-\u9fa5]/.test(raw) && !hasUntranslatedEnglishResidue(raw)) return raw;

  // 0. 离子盐类阳离子前缀倒装："sodium <anion>" -> "<阴离子中文>钠"
  for (const [catRe, catZh] of SALT_CATION_PREFIX_ZH) {
    if (catRe.test(raw)) {
      const rest = raw.replace(catRe, '').trim();
      const restZh = translateIupacEnToZh(rest);
      const out = `${restZh}${catZh}`;
      return hasUntranslatedEnglishResidue(out) ? raw : out;
    }
  }

  // 0.5 酰卤与卤代烃："propanoyl chloride" -> "丙酰氯"，"benzyl bromide" -> "苄基溴"
  const acylHalMatch = raw.match(/^(.+?)oyl\s+(chloride|bromide|fluoride|iodide)$/i);
  if (acylHalMatch) {
    const stemZh = translateSimpleSegmentZh(`${acylHalMatch[1]}ane`).replace(/[烷基]$/, '');
    const halZh = HALIDE_SUFFIX_ZH[acylHalMatch[2].toLowerCase()] ?? '';
    const out = `${stemZh}酰${halZh}`;
    return hasUntranslatedEnglishResidue(out) ? raw : out;
  }
  const triHalMatch = raw.match(/^(.+?)\s+(tri|tetra|di)?(chloride|bromide|fluoride|iodide)$/i);
  if (triHalMatch) {
    const cationZh = translateIupacEnToZh(triHalMatch[1]);
    const mult =
      triHalMatch[2]?.toLowerCase() === 'tri'
        ? '三'
        : triHalMatch[2]?.toLowerCase() === 'tetra'
          ? '四'
          : triHalMatch[2]?.toLowerCase() === 'di'
            ? '二'
            : '';
    const halZh = HALIDE_SUFFIX_ZH[triHalMatch[3].toLowerCase()] ?? '';
    const out = mult ? `${mult}${halZh}化${cationZh}` : `${cationZh}${halZh}`;
    return hasUntranslatedEnglishResidue(out) ? raw : out;
  }

  // 0.6 醇类双词："<group> alcohol" -> "<取代基>醇"
  const alcMatch = raw.match(/^(.+?)\s+alcohol$/i);
  if (alcMatch) {
    const out = `${translateIupacEnToZh(alcMatch[1]).replace(/基$/, '')}醇`;
    return hasUntranslatedEnglishResidue(out) ? raw : out;
  }

  // 1. 酯类双词倒装："(<stereo>-)?<alcohol radical> <acyl>oate/acetate/benzoate/formate"
  const esterParts = raw.match(/^(\([^)]+\)-)?(.+?)\s+([^\s]*(?:oate|acetate|benzoate|formate))$/i);
  if (esterParts) {
    const st = esterParts[1] ?? '';
    const alcZh = translateIupacEnToZh(esterParts[2]).replace(/基$/, '');
    const acylZh = translateSimpleSegmentZh(esterParts[3]);
    const cleanAcyl = acylZh.endsWith('酸') ? acylZh : `${acylZh}酸`;
    const joiner = /^\d/.test(alcZh) ? '-' : '';
    const out = `${st}${cleanAcyl}${joiner}${alcZh}酯`;
    return hasUntranslatedEnglishResidue(out) ? raw : out;
  }

  // 2. 酸酐："X anhydride" -> "X酐"
  const anhMatch = raw.match(/^(.+?)\s+anhydride$/i);
  if (anhMatch) {
    const out = `${translateIupacEnToZh(anhMatch[1])}酐`;
    return hasUntranslatedEnglishResidue(out) ? raw : out;
  }

  // 2.4 碳正离子 -ylium："(2E)-penta-2,4-dien-1-ylium" -> "(2E)-戊-2,4-二烯-1-基阳离子"
  const yliumMatch = raw.match(/^(.+?)-(\d+)-ylium$/i);
  if (yliumMatch) {
    const baseZh = translateIupacEnToZh(`${yliumMatch[1]}e`);
    const out = `${baseZh}-${yliumMatch[2]}-基阳离子`;
    return hasUntranslatedEnglishResidue(out) ? raw : out;
  }

  // 2.5 离子后缀："X cation / dication / anion / dianion / radical cation / radical anion"
  const ionSuffixMatch = raw.match(
    /^(.+?)\s+(?:(\([+-]\d+\))\s+)?(radical\s+cation|radical\s+anion|trication|dication|cation|trianion|dianion|anion)$/i
  );
  if (ionSuffixMatch) {
    const baseZh = translateIupacEnToZh(ionSuffixMatch[1]);
    const chargeTag = ionSuffixMatch[2] ?? '';
    const kindLower = ionSuffixMatch[3].toLowerCase().replace(/\s+/g, ' ');
    const zhKindMap: Record<string, string> = {
      cation: '阳离子',
      dication: '二价阳离子',
      trication: '三价阳离子',
      anion: '阴离子',
      dianion: '二价阴离子',
      trianion: '三价阴离子',
      'radical cation': '自由基阳离子',
      'radical anion': '自由基阴离子',
    };
    const out = `${baseZh}${chargeTag}${zhKindMap[kindLower] ?? '离子'}`;
    return hasUntranslatedEnglishResidue(out) ? raw : out;
  }

  // 3. 递归拆分多级括号（圆括号 ()、方括号 []、花括号 {}）外与内的子结构，逐段转译，确保复杂嵌套取代基与位次分隔不丢失
  let buf = '';
  let result = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(' || ch === ')' || ch === '[' || ch === ']' || ch === '{' || ch === '}') {
      if (buf) {
        if (/^(?:\d*[EZRS],?)+$/i.test(buf) && (ch === ')' || ch === ']')) {
          result += buf;
        } else {
          result += translateSimpleSegmentZh(buf);
        }
        buf = '';
      }
      result += ch;
    } else {
      buf += ch;
    }
  }
  if (buf) result += translateSimpleSegmentZh(buf);
  result = result.replace(/\s+/g, '');

  // 质量门禁：绝不返回夹杂未译英文的半吊子拼接词
  if (hasUntranslatedEnglishResidue(result)) {
    return raw;
  }
  return result;
}

export interface OfflineSystematicNameResult {
  nameZh: string;
  nameEn: string;
  source: 'iupac-rules';
}

const EN_CATION_RE = /(?:cation|ion\b|ium\b|ylium|proton|positron|⁺|\(\+\d*\)|\d*\+$)/i;
const EN_ANION_RE = /(?:anion|ion\b|ate\b|ide\b|ite\b|electron|⁻|\(-\d*\)|\d*-$)/i;
const ZH_CATION_RE = /(?:阳离子|正离子|离子|鎓|铵|钅|质子|正电子|⁺|\(\+\d*\)|\d*\+$)/;
const ZH_ANION_RE = /(?:阴离子|负离子|离子|根|酸根|化物|电子|⁻|\(-\d*\)|\d*-$)/;

/** 确保净电荷不为零的英文 IUPAC 名称带有离子标识 */
export function ensureIonNameEn(nameEn: string, netCharge: number): string {
  const s = (nameEn ?? '').trim();
  if (!s || !Number.isFinite(netCharge) || netCharge === 0) return s;
  const q = Math.round(netCharge);
  if (q > 0) {
    if (EN_CATION_RE.test(s)) return s;
    if (q === 1) return `${s} cation`;
    if (q === 2) return `${s} dication`;
    if (q === 3) return `${s} trication`;
    return `${s} (+${q}) cation`;
  }
  const aq = Math.abs(q);
  if (EN_ANION_RE.test(s)) return s;
  if (aq === 1) return `${s} anion`;
  if (aq === 2) return `${s} dianion`;
  if (aq === 3) return `${s} trianion`;
  return `${s} (-${aq}) anion`;
}

/** 确保净电荷不为零的中文卡片标题带有阳离子/阴离子标识 */
export function ensureIonTitleZh(titleZh: string, netCharge: number): string {
  const s = (titleZh ?? '').trim();
  if (!s || !Number.isFinite(netCharge) || netCharge === 0) return s;
  const q = Math.round(netCharge);
  if (q > 0) {
    if (ZH_CATION_RE.test(s)) return s;
    if (q === 1) return `${s}阳离子`;
    if (q === 2) return `${s}二价阳离子`;
    if (q === 3) return `${s}三价阳离子`;
    return `${s}(+${q})阳离子`;
  }
  const aq = Math.abs(q);
  if (ZH_ANION_RE.test(s)) return s;
  if (aq === 1) return `${s}阴离子`;
  if (aq === 2) return `${s}二价阴离子`;
  if (aq === 3) return `${s}三价阴离子`;
  return `${s}(-${aq})阴离子`;
}

/**
 * 本地规则二次核验：校验外部模型（如 STOUT V2）或在线返回的英文 IUPAC 名是否与分子图自洽，
 * 拦截卤素/杂原子幻觉、丢弃杂原子支链的裸烃截断名，以及净电荷不为零却丢失离子后缀的错名。
 */
export function verifyIupacNameAgainstGraph(
  nameEn: string,
  graph: ChemGraph
): { valid: boolean; reason?: string } {
  const s = nameEn.trim().toLowerCase();
  if (!s || s.length < 2) return { valid: false, reason: 'empty' };
  const elCounts = new Map<number, number>();
  let netCharge = 0;
  let hasParticle = false;
  for (const a of graph.atoms) {
    if (a.atomic_num <= 0) hasParticle = true;
    elCounts.set(a.atomic_num, (elCounts.get(a.atomic_num) ?? 0) + 1);
    netCharge += a.formal_charge || 0;
  }
  const has = (z: number) => (elCounts.get(z) ?? 0) > 0;

  // 1. 禁止模型幻觉出分子中不存在的卤素/硫/磷/硅/硼词素
  if (/(?:fluoro|fluoride)/.test(s) && !has(9)) return { valid: false, reason: 'hallucinated-F' };
  if (/(?:chloro|chloride)/.test(s) && !has(17)) return { valid: false, reason: 'hallucinated-Cl' };
  if (/(?:bromo|bromide)/.test(s) && !has(35)) return { valid: false, reason: 'hallucinated-Br' };
  if (/(?:iodo|iodide)/.test(s) && !has(53)) return { valid: false, reason: 'hallucinated-I' };
  if (/(?:sulf|thio|mercapto)/.test(s) && !has(16)) return { valid: false, reason: 'hallucinated-S' };
  if (/(?:phosph)/.test(s) && !has(15)) return { valid: false, reason: 'hallucinated-P' };
  if (/(?:silyl|silan|silox)/.test(s) && !has(14)) return { valid: false, reason: 'hallucinated-Si' };
  if (/(?:boron|boric|boran|boryl)/.test(s) && !has(5)) return { valid: false, reason: 'hallucinated-B' };

  // 2. 禁止分子含卤素或硫/磷时被截断为纯烃名（如把大蒜素+HBr 截断为 propene）
  if (has(35) && !/(?:bromo|bromide)/.test(s)) return { valid: false, reason: 'missing-Br' };
  if (has(17) && !/(?:chloro|chloride)/.test(s)) return { valid: false, reason: 'missing-Cl' };
  if (has(9) && !/(?:fluoro|fluoride)/.test(s)) return { valid: false, reason: 'missing-F' };
  if (has(53) && !/(?:iodo|iodide)/.test(s)) return { valid: false, reason: 'missing-I' };
  if (has(16) && !/(?:sulf|thio|mercapto|allicin|cysteine|methionine|biotin|thiazole|thiophene|dmso)/.test(s)) {
    return { valid: false, reason: 'missing-S' };
  }

  // 3. 净电荷不为零的离子物种，英文名必须体现离子电荷身份
  if (!hasParticle && netCharge !== 0) {
    if (netCharge > 0 && !EN_CATION_RE.test(s)) {
      return { valid: false, reason: 'missing-ion-charge-en' };
    }
    if (netCharge < 0 && !EN_ANION_RE.test(s)) {
      return { valid: false, reason: 'missing-ion-charge-en' };
    }
  }
  return { valid: true };
}

/**
 * 中文标题与分子图一致性核验：
 * - 拦截把含卤素/硫/磷/氧/氮等杂原子的复杂分子截断为纯烃中文名的错名；
 * - 拦截净电荷不为零的离子被标成中性分子名（如把庚三烯基阳离子标成「庚-1,3,5-三烯」）。
 */
export function verifyChineseTitleAgainstGraph(
  titleZh: string,
  graph: ChemGraph
): { valid: boolean; reason?: string } {
  const s = (titleZh ?? '').trim();
  if (!s) return { valid: false, reason: 'empty' };
  const hasParticle = graph.atoms.some((a) => a.atomic_num <= 0);
  const hasHetero = graph.atoms.some((a) => a.atomic_num !== 6 && a.atomic_num !== 1);
  if (
    hasHetero &&
    /^(?:\([0-9,EZRS]+\)-)?[0-9,\-\(\)\[\]顺反环正异叔仲新甲乙丙丁戊己庚辛壬癸一二三四五六七八九十基]+(?:烷|烯|炔|二烯|三烯|苯)$/.test(
      s
    )
  ) {
    return { valid: false, reason: 'truncated-hydrocarbon-zh' };
  }
  const netCharge = graph.atoms.reduce((sum, a) => sum + (a.formal_charge || 0), 0);
  if (!hasParticle && netCharge !== 0) {
    if (netCharge > 0 && !ZH_CATION_RE.test(s)) {
      return { valid: false, reason: 'missing-ion-charge-zh' };
    }
    if (netCharge < 0 && !ZH_ANION_RE.test(s)) {
      return { valid: false, reason: 'missing-ion-charge-zh' };
    }
  }
  return { valid: true };
}

export function generateSystematicNameOffline(
  graph: ChemGraph,
  opts?: {
    cipLabels?: Array<{ atomId?: number; label: string }>;
    cipBonds?: Array<{ bondId: number; label: 'E' | 'Z' }>;
  }
): OfflineSystematicNameResult {
  // DMSO·AsF5 1:1 路易斯酸碱加合物（As⁻/O⁺ O→As 键）：专用系统名，避免被拆成 DMSO 的“甲基亚磺酰基甲烷”
  if (computeSummary(graph).formula === 'C2H6AsF5OS') {
    const hasAsO = graph.bonds.some((b) => {
      const a1 = graph.atoms.find((a) => a.id === b.from);
      const a2 = graph.atoms.find((a) => a.id === b.to);
      return (
        (a1?.atomic_num === 33 && a2?.atomic_num === 8) ||
        (a1?.atomic_num === 8 && a2?.atomic_num === 33)
      );
    });
    if (hasAsO) {
      return { nameZh: '二甲基亚砜·五氟化砷加合物', nameEn: 'DMSO·AsF5 adduct', source: 'iupac-rules' };
    }
  }
  // 正螺烯（[m]Helicene, m >= 5）优先于通用分子式兜底：纯图论识别，输出中文六螺烯 / 英文 hexahelicene
  const heliceneOrder = detectHeliceneOrder(graph);
  if (heliceneOrder) {
    const prefix: Record<number, string> = {
      4: 'tetrahelicene',
      5: 'pentahelicene',
      6: 'hexahelicene',
      7: 'heptahelicene',
      8: 'octahelicene',
      9: 'nonahelicene',
      10: 'decahelicene',
    };
    const heliceneEn = prefix[heliceneOrder] ?? `[${heliceneOrder}]helicene`;
    const heliceneZh = translateIupacEnToZh(heliceneEn);
    if (heliceneZh && heliceneZh !== heliceneEn) {
      return { nameZh: heliceneZh, nameEn: heliceneEn, source: 'iupac-rules' };
    }
  }
  const netCharge = graph.atoms.reduce((sum, a) => sum + (a.formal_charge || 0), 0);
  const hasParticle = graph.atoms.some((a) => a.atomic_num <= 0);
  const rawEn = generateOfflineIupacName(graph, opts?.cipLabels, opts?.cipBonds);
  const nameEn = !hasParticle && netCharge !== 0 && rawEn !== 'Empty' ? ensureIonNameEn(rawEn, netCharge) : rawEn;
  const rawZh = translateIupacEnToZh(nameEn);
  const nameZh = !hasParticle && netCharge !== 0 && rawZh ? ensureIonTitleZh(rawZh, netCharge) : rawZh;
  return { nameZh, nameEn, source: 'iupac-rules' };
}
