import { buildNucleicFromSequence, buildPeptideFromSequence } from '../kernel/biopolymerEngine';
import { parseSimpleIupacOffline } from '../kernel/iupacEngine';
import { searchKbSqlite } from '../kernel/kernelBridge';
import { ensureExtendedSubstancesLoaded, getAllSubstances } from '../kernel/substanceEncyclopedia';
import { getAllStructureTemplates } from '../kernel/templateLibrary';
import { findSpeciesByQuery, speciesToCardMeta, type SpeciesCardMeta } from '../kernel/speciesRegistry';

const UNICODE_SUB_MAP: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
};
const UNICODE_SUP_MAP: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-',
};

function normalizeUnicodeFormula(raw: string): string {
  return raw
    .trim()
    .replace(/[₀-₉]/g, (c) => UNICODE_SUB_MAP[c] ?? c)
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/g, (c) => UNICODE_SUP_MAP[c] ?? c)
    .replace(/[−–—]/g, '-')
    .replace(/≡/g, '#');
}

/**
 * 确定性结构简式（Condensed Structural Formula）转标准 SMILES：
 * 支持含 Unicode 上下标与端基/全局电荷的有机结构简式，如：
 * - CH₂CH=CHCH=CHCH=CH₂⁺ -> [CH2+]C=CC=CC=C
 * - CH2=CH-CH2+ -> C=C[CH2+]
 * - CH3CH2OH -> CCO
 * - CH3COOH / CH3COO- -> CC(=O)O / CC(=O)[O-]
 * - (CH3)2CHOH -> CC(C)O
 */
export function parseCondensedFormulaToSmiles(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed) || /[\u4e00-\u9fff]/.test(trimmed)) return null;

  // 优先在规整前剥离 Unicode 上标电荷（避免将 CH₂⁺ 中下标 ₂ 误吞进电荷）
  let preBody = trimmed;
  let overallCharge = 0;
  const uniSupTail = preBody.match(/^(.*?)([⁰¹²³⁴⁵⁶⁷⁸⁹]*[⁺⁻])$/);
  if (uniSupTail && uniSupTail[1].length > 0 && !uniSupTail[1].endsWith('[')) {
    preBody = uniSupTail[1];
    const chgNorm = normalizeUnicodeFormula(uniSupTail[2]);
    const sign = chgNorm.includes('-') ? -1 : 1;
    const mag = parseInt(chgNorm.replace(/[+-]/g, ''), 10) || 1;
    overallCharge = sign * mag;
  }

  const norm = normalizeUnicodeFormula(preBody);
  if (!norm) return null;
  if (!/(?:C|N|O|S|P|Si|B)H\d?/.test(norm)) return null;
  if (!/^[A-Za-z0-9=#[()\]+\-^]+$/.test(norm)) return null;

  let body = norm;
  if (overallCharge === 0) {
    const bracketed = body.match(/^\[(.+)\]([0-9]*[+-]|[+-][0-9]*)$/);
    if (bracketed) {
      body = bracketed[1];
      const chgStr = bracketed[2];
      const sign = chgStr.includes('-') ? -1 : 1;
      const mag = parseInt(chgStr.replace(/[+-]/g, ''), 10) || 1;
      overallCharge = sign * mag;
    } else {
      const caretChg = body.match(/^(.*?)\^([0-9]*[+-]|[+-][0-9]*)$/);
      if (caretChg && caretChg[1].length > 0) {
        body = caretChg[1];
        const chgStr = caretChg[2];
        const sign = chgStr.includes('-') ? -1 : 1;
        const mag = parseInt(chgStr.replace(/[+-]/g, ''), 10) || 1;
        overallCharge = sign * mag;
      } else {
        // 仅剥离纯符号末端电荷（如 CH2=CH-CH2+、CH3COO-、++ / --），绝不吞噬前面 H2 等原子下标数字
        const tailSign = body.match(/^(.*?)(\+{1,3}|-{1,3})$/);
        if (tailSign && tailSign[1].length > 0 && !tailSign[1].endsWith('[')) {
          body = tailSign[1];
          const chgStr = tailSign[2];
          overallCharge = chgStr[0] === '-' ? -chgStr.length : chgStr.length;
        }
      }
    }
  }

  let expanded = body
    .replace(/COOH(?=$|[)\-])/, 'C(=O)OH')
    .replace(/COO(?=$|[)\-])/, 'C(=O)O')
    .replace(/CHO(?=$|[)\-])/, 'C(=O)H')
    .replace(/CONH2(?=$|[)\-])/, 'C(=O)NH2')
    .replace(/CN(?=$|[)\-])/, 'C#N');

  const leadRepeat = expanded.match(/^(\([^()]+\))(\d*)([A-Z][a-z]?H?\d?)(.*)$/);
  if (leadRepeat) {
    const grp = leadRepeat[1];
    const cnt = Math.max(1, Math.min(4, parseInt(leadRepeat[2] || '1', 10)));
    const host = leadRepeat[3];
    const rest = leadRepeat[4];
    expanded = `${host}${grp.repeat(cnt)}${rest}`;
  }
  expanded = expanded.replace(/(\([^()]+\))(\d+)/g, (_, g: string, n: string) =>
    g.repeat(Math.max(1, Math.min(6, parseInt(n, 10))))
  );

  interface CfAtom {
    id: number;
    sym: string;
    hCount: number;
    charge: number;
  }
  interface CfBond {
    u: number;
    v: number;
    order: 1 | 2 | 3;
  }
  const atoms: CfAtom[] = [];
  const bonds: CfBond[] = [];
  const branchStack: number[] = [];
  let prevAtom = -1;
  let pendingOrder: 1 | 2 | 3 = 1;
  let pos = 0;

  const TWO_LETTER = /^(Cl|Br|Si|Na|Li|Mg|Ca|Fe|Cu|Zn|Al|Se)/;
  const ONE_LETTER = /^([CNOSPFIBH])/;

  while (pos < expanded.length) {
    const ch = expanded[pos];
    if (ch === '=') {
      pendingOrder = 2;
      pos += 1;
      continue;
    }
    if (ch === '#') {
      pendingOrder = 3;
      pos += 1;
      continue;
    }
    if (ch === '-') {
      pendingOrder = 1;
      pos += 1;
      continue;
    }
    if (ch === '(') {
      if (prevAtom < 0) return null;
      branchStack.push(prevAtom);
      pos += 1;
      continue;
    }
    if (ch === ')') {
      if (branchStack.length === 0) return null;
      prevAtom = branchStack.pop()!;
      pendingOrder = 1;
      pos += 1;
      continue;
    }

    const rest = expanded.slice(pos);
    const m2 = rest.match(TWO_LETTER);
    const m1 = !m2 ? rest.match(ONE_LETTER) : null;
    const sym = m2 ? m2[1] : m1 ? m1[1] : null;
    if (!sym) return null;
    pos += sym.length;

    if (sym === 'H') {
      const mNum = expanded.slice(pos).match(/^(\d+)/);
      const cnt = mNum ? parseInt(mNum[1], 10) : 1;
      if (mNum) pos += mNum[1].length;
      if (prevAtom >= 0) {
        atoms[prevAtom].hCount += cnt;
      } else {
        return null;
      }
      pendingOrder = 1;
      continue;
    }

    let hCount = 0;
    const hMatch = expanded.slice(pos).match(/^H(\d?)/);
    if (hMatch) {
      hCount = hMatch[1] ? parseInt(hMatch[1], 10) : 1;
      pos += hMatch[0].length;
    }

    let atomCharge = 0;
    if (expanded[pos] === '+') {
      atomCharge = 1;
      pos += 1;
    }

    const id = atoms.length;
    atoms.push({ id, sym, hCount, charge: atomCharge });
    if (prevAtom >= 0) {
      bonds.push({ u: prevAtom, v: id, order: pendingOrder });
    }
    prevAtom = id;
    pendingOrder = 1;
  }

  if (atoms.length < 2 || branchStack.length !== 0) return null;

  const bondOrderSum = new Array<number>(atoms.length).fill(0);
  for (const b of bonds) {
    bondOrderSum[b.u] += b.order;
    bondOrderSum[b.v] += b.order;
  }
  const DEFAULT_VALENCE: Record<string, number> = {
    C: 4, Si: 4, N: 3, P: 3, O: 2, S: 2, Se: 2, B: 3, F: 1, Cl: 1, Br: 1, I: 1,
  };

  if (overallCharge !== 0) {
    const matchesChargeValence = (a: CfAtom, q: number): boolean => {
      const v0 = DEFAULT_VALENCE[a.sym];
      if (!v0) return false;
      const v = bondOrderSum[a.id] + a.hCount;
      if (q > 0) {
        return a.sym === 'C' ? v === v0 - q : v === v0 + q || v === v0 - q;
      }
      return v === v0 + q;
    };
    const last = atoms[atoms.length - 1];
    if (last.charge === 0 && matchesChargeValence(last, overallCharge)) {
      last.charge = overallCharge;
    } else {
      const candidate = atoms.find((a) => a.charge === 0 && matchesChargeValence(a, overallCharge));
      if (candidate) {
        candidate.charge = overallCharge;
      } else {
        last.charge += overallCharge;
      }
    }
  }

  // 自动配对相邻价态亏缺原子（处理省略 '=' / '#' 的结构简式，如 CH2CHCH2+ -> C=C[CH2+]、CH2CH2 -> C=C、CHCH -> C#C）
  const expectedValenceFor = (a: CfAtom): number | undefined => {
    const v0 = DEFAULT_VALENCE[a.sym];
    if (v0 === undefined) return undefined;
    if (a.charge === 0) return v0;
    if (a.sym === 'C') return Math.max(1, v0 - Math.abs(a.charge));
    return Math.max(1, v0 + a.charge);
  };
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const b of bonds) {
      if (b.order >= 3) continue;
      const au = atoms[b.u];
      const av = atoms[b.v];
      const eu = expectedValenceFor(au);
      const ev = expectedValenceFor(av);
      if (eu === undefined || ev === undefined) continue;
      const defU = eu - (bondOrderSum[b.u] + au.hCount);
      const defV = ev - (bondOrderSum[b.v] + av.hCount);
      if (defU > 0 && defV > 0) {
        const inc = Math.min(3 - b.order, defU, defV);
        if (inc > 0) {
          b.order = (b.order + inc) as 1 | 2 | 3;
          bondOrderSum[b.u] += inc;
          bondOrderSum[b.v] += inc;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const children = new Map<number, Array<{ to: number; order: 1 | 2 | 3 }>>();
  for (let i = 0; i < atoms.length; i++) children.set(i, []);
  for (const b of bonds) {
    children.get(b.u)!.push({ to: b.v, order: b.order });
  }
  const formatAtom = (a: CfAtom): string => {
    const v0 = DEFAULT_VALENCE[a.sym];
    const v = bondOrderSum[a.id] + a.hCount;
    const needsBracket = a.charge !== 0 || (v0 !== undefined && v !== v0);
    if (!needsBracket) return a.sym;
    const hStr = a.hCount === 0 ? '' : a.hCount === 1 ? 'H' : `H${a.hCount}`;
    const cStr =
      a.charge === 0
        ? ''
        : a.charge === 1
          ? '+'
          : a.charge === -1
            ? '-'
            : a.charge > 1
              ? `+${a.charge}`
              : `${a.charge}`;
    return `[${a.sym}${hStr}${cStr}]`;
  };
  const emit = (u: number): string => {
    let out = formatAtom(atoms[u]);
    const chs = children.get(u) ?? [];
    for (let i = 0; i < chs.length; i++) {
      const { to, order } = chs[i];
      const bSym = order === 2 ? '=' : order === 3 ? '#' : '';
      const sub = `${bSym}${emit(to)}`;
      out += i < chs.length - 1 ? `(${sub})` : sub;
    }
    return out;
  };

  const smiles = emit(0);
  return smiles.length >= 2 ? smiles : null;
}

/**
 * 确定性名称转结构查库链（严格按优先级执行，零幻觉）：
 * 1. 生物大分子序列快捷指令（pep:AGFV / dna:ATGC / rna:AUGC）
 * 2. 本地内置高频分子字典 + 离线系统 IUPAC 解析（0 ms）
 * 3. 纯本地标准 SMILES 识别
 * 4. OPSIN 系统 IUPAC 命名解析 API（联网时）
 * 5. PubChem REST API（联网时）
 */

export interface LookupResult {
  name: string;
  smiles: string;
  source: 'local-dict' | 'sqlite-kb' | 'opsin' | 'pubchem';
  verified: boolean;
  /** 同素异形体/晶型物种元数据（speciesId、CAS、结构类型、相态、热力学键等） */
  speciesMeta?: SpeciesCardMeta;
}

export const LOCAL_MOLECULE_DICT: Array<{ aliases: string[]; name: string; smiles: string }> = [
  { aliases: ['caffeine', '咖啡因'], name: '咖啡因 (Caffeine)', smiles: 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C' },
  { aliases: ['aspirin', '阿司匹林', '乙酰水杨酸'], name: '阿司匹林 (Aspirin)', smiles: 'CC(=O)Oc1ccccc1C(=O)O' },
  { aliases: ['ibuprofen', '布洛芬'], name: '(S)-布洛芬', smiles: 'CC(C)Cc1ccc([C@H](C)C(=O)O)cc1' },
  { aliases: ['benzene', '苯', '苯环'], name: '苯 (Benzene)', smiles: 'c1ccccc1' },
  { aliases: ['cyclohexane', '环己烷'], name: '环己烷 (Cyclohexane)', smiles: 'C1CCCCC1' },
  { aliases: ['glucose', '葡萄糖', 'd-glucose'], name: 'D-葡萄糖', smiles: 'OC[C@H]1OC(O)[C@H](O)[C@@H](O)[C@@H]1O' },
  { aliases: ['ethanol', '乙醇', '酒精'], name: '乙醇 (Ethanol)', smiles: 'CCO' },
  { aliases: ['acetic acid', '乙酸', '醋酸'], name: '乙酸 (Acetic acid)', smiles: 'CC(=O)O' },
  { aliases: ['malonic acid', '丙二酸'], name: '丙二酸 (Malonic acid)', smiles: 'O=C(O)CC(=O)O' },
  { aliases: ['salicylic acid', '水杨酸'], name: '水杨酸 (Salicylic acid)', smiles: 'O=C(O)c1ccccc1O' },
  { aliases: ['penicillin g', '青霉素', '青霉素g'], name: '青霉素 G', smiles: 'CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)O' },
  { aliases: ['paracetamol', 'acetaminophen', '对乙酰氨基酚', '扑热息痛'], name: '对乙酰氨基酚', smiles: 'CC(=O)Nc1ccc(O)cc1' },
  { aliases: ['aniline', '苯胺'], name: '苯胺 (Aniline)', smiles: 'Nc1ccccc1' },
  { aliases: ['phenol', '苯酚'], name: '苯酚 (Phenol)', smiles: 'Oc1ccccc1' },
  { aliases: ['toluene', '甲苯'], name: '甲苯 (Toluene)', smiles: 'Cc1ccccc1' },
  { aliases: ['acetone', '丙酮'], name: '丙酮 (Acetone)', smiles: 'CC(=O)C' },
  { aliases: ['pyridine', '吡啶'], name: '吡啶 (Pyridine)', smiles: 'c1ccncc1' },
  { aliases: ['dmso', '二甲基亚砜'], name: 'DMSO', smiles: 'CS(=O)C' },
  { aliases: ['thf', '四氢呋喃'], name: '四氢呋喃 (THF)', smiles: 'C1CCOC1' },
  { aliases: ['ethyl acetate', '乙酸乙酯'], name: '乙酸乙酯', smiles: 'CCOC(=O)C' },
  { aliases: ['naphthalene', '萘'], name: '萘 (Naphthalene)', smiles: 'c1ccc2ccccc2c1' },
  { aliases: ['tetralin', '1,2,3,4-tetrahydronaphthalene', '四氢萘', '四氢化萘', '1,2,3,4-四氢萘'], name: '四氢萘 (Tetralin)', smiles: 'C1CCCc2ccccc21' },
  { aliases: ['decalin', 'decahydronaphthalene', '十氢萘', '十氢化萘'], name: '十氢萘 (Decalin)', smiles: 'C1CCC2CCCCC2C1' },
  { aliases: ['butylbenzene', 'n-butylbenzene', '正丁基苯', '丁基苯'], name: '正丁基苯 (Butylbenzene)', smiles: 'CCCCc1ccccc1' },
  { aliases: ['butylcyclohexane', 'n-butylcyclohexane', '丁基环己烷', '正丁基环己烷'], name: '正丁基环己烷', smiles: 'CCCCC1CCCCC1' },
  { aliases: ['ethylbenzene', '乙苯'], name: '乙苯 (Ethylbenzene)', smiles: 'CCc1ccccc1' },
  { aliases: ['o-xylene', '邻二甲苯'], name: '邻二甲苯 (o-Xylene)', smiles: 'Cc1ccccc1C' },
  { aliases: ['m-xylene', '间二甲苯'], name: '间二甲苯 (m-Xylene)', smiles: 'Cc1cccc(C)c1' },
  { aliases: ['p-xylene', 'xylene', '对二甲苯', '二甲苯'], name: '对二甲苯 (p-Xylene)', smiles: 'Cc1ccc(C)cc1' },
  { aliases: ['styrene', '苯乙烯'], name: '苯乙烯 (Styrene)', smiles: 'C=Cc1ccccc1' },
  { aliases: ['anthracene', '蒽'], name: '蒽 (Anthracene)', smiles: 'c1ccc2cc3ccccc3cc2c1' },
  { aliases: ['phenanthrene', '菲'], name: '菲 (Phenanthrene)', smiles: 'c1ccc2c(c1)ccc3ccccc23' },
  { aliases: ['cyclohexene', '环己烯'], name: '环己烯 (Cyclohexene)', smiles: 'C1=CCCCC1' },
  { aliases: ['benzoic acid', '苯甲酸'], name: '苯甲酸 (Benzoic acid)', smiles: 'O=C(O)c1ccccc1' },
  { aliases: ['benzaldehyde', '苯甲醛'], name: '苯甲醛 (Benzaldehyde)', smiles: 'O=Cc1ccccc1' },
  { aliases: ['acetophenone', '苯乙酮'], name: '苯乙酮 (Acetophenone)', smiles: 'CC(=O)c1ccccc1' },
  { aliases: ['nitrobenzene', '硝基苯'], name: '硝基苯 (Nitrobenzene)', smiles: 'O=[N+]([O-])c1ccccc1' },
  { aliases: ['chlorobenzene', '氯苯'], name: '氯苯 (Chlorobenzene)', smiles: 'Clc1ccccc1' },
  { aliases: ['bromobenzene', '溴苯'], name: '溴苯 (Bromobenzene)', smiles: 'Brc1ccccc1' },
  { aliases: ['methanol', '甲醇'], name: '甲醇 (Methanol)', smiles: 'CO' },
  { aliases: ['propane', '丙烷'], name: '丙烷 (Propane)', smiles: 'CCC' },
  { aliases: ['butane', 'n-butane', '丁烷', '正丁烷'], name: '正丁烷 (Butane)', smiles: 'CCCC' },
  { aliases: ['hexane', 'n-hexane', '己烷', '正己烷'], name: '正己烷 (Hexane)', smiles: 'CCCCCC' },
  { aliases: ['cyclopentane', '环戊烷'], name: '环戊烷 (Cyclopentane)', smiles: 'C1CCCC1' },
  { aliases: ['dcm', 'dichloromethane', '二氯甲烷'], name: '二氯甲烷 (DCM)', smiles: 'ClCCl' },
  { aliases: ['chloroform', '氯仿', '三氯甲烷'], name: '氯仿 (Chloroform)', smiles: 'ClC(Cl)Cl' },
  { aliases: ['acetonitrile', '乙腈'], name: '乙腈 (Acetonitrile)', smiles: 'CC#N' },
  { aliases: ['dmf', 'n,n-dimethylformamide', '二甲基甲酰胺'], name: 'DMF', smiles: 'CN(C)C=O' },
  { aliases: ['adamantane', '金刚烷'], name: '金刚烷 (Adamantane)', smiles: 'C1C2CC3CC1CC(C2)C3' },
  { aliases: ['amantadine', '1-aminoadamantane', '金刚烷胺', '1-氨基金刚烷'], name: '金刚烷胺 (Amantadine)', smiles: 'NC12CC3CC(CC(C3)C1)C2' },
  { aliases: ['memantine', '美金刚'], name: '美金刚 (Memantine)', smiles: 'CC12CC3CC(C)(C1)CC(N)(C3)C2' },
  { aliases: ['cubane', '立方烷'], name: '立方烷 (Cubane)', smiles: 'C12C3C4C1C5C2C3C45' },
  { aliases: ['norbornane', '降冰片烷'], name: '降冰片烷 (Norbornane)', smiles: 'C1CC2CCC1C2' },
  { aliases: ['camphor', '樟脑'], name: '樟脑 (Camphor)', smiles: 'CC1(C)C2CCC1(C)C(=O)C2' },
  { aliases: ['bicyclo[2.2.2]octane', '双环[2.2.2]辛烷'], name: '双环[2.2.2]辛烷', smiles: 'C1CC2CCC1CC2' },
  { aliases: ['prismane', '棱柱烷'], name: '棱柱烷 (Prismane)', smiles: 'C12C3C1C4C2C34' },
];

export async function lookupStructureByName(query: string): Promise<LookupResult> {
  const q = query.trim();
  if (!q) throw new Error('请输入化合物名称、SMILES 或序列（如 pep:AGFV / dna:ATGC）');

  // 0. 生物大分子序列构建快捷指令（pep: / dna: / rna:）
  if (/^pep:/i.test(q)) {
    const pep = buildPeptideFromSequence(q);
    return {
      name: `肽链 ${pep.sequence1} (pI ${pep.isoelectricPoint})`,
      smiles: pep.smiles,
      source: 'local-dict',
      verified: true,
    };
  }
  if (/^dna:/i.test(q)) {
    const nuc = buildNucleicFromSequence(q, 'DNA');
    return {
      name: `DNA 5'-${nuc.sequence}-3' (Tm ${nuc.tmCelsius}°C)`,
      smiles: nuc.smiles,
      source: 'local-dict',
      verified: true,
    };
  }
  if (/^rna:/i.test(q)) {
    const nuc = buildNucleicFromSequence(q, 'RNA');
    return {
      name: `RNA 5'-${nuc.sequence}-3' (Tm ${nuc.tmCelsius}°C)`,
      smiles: nuc.smiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 0.5 正六螺烯（[6]helicene / hexahelicene / 六螺烯）：内置规范 SMILES，避免 [6]helicene 这样的方括号名被误当 SMILES 或依赖 OPSIN 漏识
  {
    const hq = q.toLowerCase().replace(/\s+/g, '');
    if (['hexahelicene', '[6]helicene', '(6)helicene', '六螺烯'].includes(hq)) {
      return {
        name: '六螺烯',
        smiles: 'c1ccc2c(c1)ccc3c2c4c(cc3)ccc5c4c6ccccc6cc5',
        source: 'local-dict',
        verified: true,
      };
    }
  }

  // 0.7 同素异形体/晶型物种注册表：CAS/通用名/具体晶型名优先解析（通用硫→α-S₈、通用磷→红磷等）
  const speciesHit = findSpeciesByQuery(q);
  if (speciesHit) {
    return {
      name: speciesHit.nameZh,
      smiles: speciesHit.smiles,
      source: 'local-dict',
      verified: true,
      speciesMeta: speciesToCardMeta(speciesHit),
    };
  }

  // 1. 本地离线字典优先（直连 10,000 条 Tier 0 本地物质百科 + 304+ 结构模板 + 基础别名）
  const lower = q.toLowerCase();
  const localHit = LOCAL_MOLECULE_DICT.find((item) =>
    item.aliases.some((a) => a.toLowerCase() === lower)
  );
  if (localHit) {
    return {
      name: localHit.name,
      smiles: localHit.smiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1.1 先确保 Tier 0 10,000 条扩展词条已就绪，再在内存百科精确匹配（毫秒级）
  await ensureExtendedSubstancesLoaded();
  const encHit = getAllSubstances().find(
    (s) =>
      s.nameZh.toLowerCase() === lower ||
      s.nameEn.toLowerCase() === lower ||
      (s.cas && s.cas.toLowerCase() === lower) ||
      s.aliases.some((a) => a.toLowerCase() === lower)
  );
  if (encHit && encHit.smiles) {
    return {
      name: encHit.nameZh,
      smiles: encHit.smiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1.15 离线结构模板库精确匹配（304+ 常见骨架/杂环/药物/配体）
  const tplHit = getAllStructureTemplates().find(
    (t) => t.nameZh.toLowerCase() === lower || t.nameEn.toLowerCase() === lower
  );
  if (tplHit && tplHit.smiles) {
    return {
      name: tplHit.nameZh,
      smiles: tplHit.smiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1.2 离线中英文系统 IUPAC 命名快速解析（如 2-bromopropane、2-溴丙烷、对氯苯甲酸、1-丁醇）
  const offlineIupac = parseSimpleIupacOffline(q);
  if (offlineIupac) {
    return {
      name: offlineIupac.name,
      smiles: offlineIupac.smiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1.4 确定性结构简式解析（支持含 Unicode 上下标与整体电荷的有机结构简式，如 CH₂CH=CHCH=CHCH=CH₂⁺、CH3CH2OH、CH3COO⁻）
  const condensedSmiles = parseCondensedFormulaToSmiles(q);
  if (condensedSmiles) {
    return {
      name: q,
      smiles: condensedSmiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1.5 纯本地 SMILES 快速识别（先规整 Unicode 上下标/电荷，避免将 c1ccccc1、CNC(=O)C 等误送入数据库模糊搜索）
  const normQ = normalizeUnicodeFormula(q);
  const looksLikeSmiles =
    !/\s/.test(normQ) &&
    /^[A-Za-z0-9@+\-[\]()\\/#=%.]+$/.test(normQ) &&
    (/[=#()[\]@\\/]/.test(normQ) ||
      /[a-zA-Z]\d/.test(normQ) ||
      /^(?:[BCNOPSFI]|Cl|Br)+$/.test(normQ));
  if (looksLikeSmiles) {
    return {
      name: q,
      smiles: normQ,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1.8 桌面端本地 SQLite FTS5 万级/五十万级离线库（严格精确匹配 CAS / 中英文名 / 别名，严禁任意模糊词条兜底）
  try {
    const sqlHits = await searchKbSqlite(q, undefined, 8, 'tier0_first');
    const exactSql = sqlHits.find(
      (r) =>
        r.smiles &&
        (r.cas.toLowerCase() === lower ||
          r.nameZh.toLowerCase() === lower ||
          r.nameEn.toLowerCase() === lower ||
          r.aliases.some((a) => a.toLowerCase() === lower))
    );
    if (exactSql && exactSql.smiles) {
      return {
        name: exactSql.nameZh || exactSql.nameEn || q,
        smiles: exactSql.smiles,
        source: 'sqlite-kb',
        verified: true,
      };
    }
  } catch {
    // 非桌面端或未安装 SQLite 数据包时静默继续
  }

  // 2. OPSIN 系统 IUPAC 命名解析
  try {
    const opsinResp = await fetch(
      `https://opsin.ch.cam.ac.uk/opsin/${encodeURIComponent(q)}.json`
    );
    if (opsinResp.ok) {
      const data = (await opsinResp.json()) as { status?: string; smiles?: string };
      if (data.status === 'SUCCESS' && data.smiles) {
        return {
          name: q,
          smiles: data.smiles,
          source: 'opsin',
          verified: true,
        };
      }
    }
  } catch {
    // 离线或超时时平滑降级到 PubChem
  }

  // 3. PubChem REST API（优先请求 IsomericSMILES / SMILES，完整保留顺反 / \ 与手性 @/@@ 构型）
  try {
    const pubResp = await fetch(
      `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(
        q
      )}/property/IsomericSMILES,SMILES,CanonicalSMILES/JSON`
    );
    if (pubResp.ok) {
      const data = (await pubResp.json()) as {
        PropertyTable?: {
          Properties?: Array<{
            IsomericSMILES?: string;
            SMILES?: string;
            CanonicalSMILES?: string;
            ConnectivitySMILES?: string;
          }>;
        };
      };
      const prop = data.PropertyTable?.Properties?.[0];
      const smiles =
        prop?.IsomericSMILES ||
        prop?.SMILES ||
        prop?.CanonicalSMILES ||
        prop?.ConnectivitySMILES;
      if (smiles) {
        return {
          name: q,
          smiles,
          source: 'pubchem',
          verified: true,
        };
      }
    }
  } catch {
    // 离线环境无法访问外网
  }

  throw new Error(`未在本地字典 / OPSIN / PubChem 中匹配到「${q}」（离线时可直接输入标准 SMILES）`);
}
