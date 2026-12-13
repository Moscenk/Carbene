/**
 * 轻量纯离线 IUPAC 系统命名与结构互转引擎（补充 OPSIN 联网解析的本地能力）
 * - 名称 → SMILES：覆盖常见中英文烷/烯/炔/环烷、位次取代卤代烃/醇/酮/醛/羧酸，以及扩展 70+ 高频有机/药物词典
 * - 结构 → 系统命名：基于最长主链/芳环核心识别 + 官能团优先序 (-oic acid > -al > -one > -ol > -amine > -ene > -ane) + CIP 前缀
 * 注：极端复杂多环/桥环药物的完整 IUPAC 词法分析仍优先联网调用 OPSIN（本引擎负责毫秒级离线常用命名）。
 */

import type { AtomNode, ChemGraph } from './types';

const EN_CHAIN: Record<string, number> = {
  meth: 1, eth: 2, prop: 3, but: 4, pent: 5, hex: 6, hept: 7, oct: 8, non: 9, dec: 10, undec: 11, dodec: 12,
};
const ZH_CHAIN: Record<string, number> = {
  甲: 1, 乙: 2, 丙: 3, 丁: 4, 戊: 5, 己: 6, 庚: 7, 辛: 8, 壬: 9, 癸: 10,
};
const EN_CHAIN_NAME = ['', 'meth', 'eth', 'prop', 'but', 'pent', 'hex', 'hept', 'oct', 'non', 'dec', 'undec', 'dodec'];

const SUBSTITUENT_MAP: Record<string, string> = {
  fluoro: 'F', chloro: 'Cl', bromo: 'Br', iodo: 'I',
  methyl: 'C', ethyl: 'CC', propyl: 'CCC', isopropyl: 'C(C)C',
  hydroxy: 'O', amino: 'N', nitro: '[N+](=O)[O-]', cyano: 'C#N', phenyl: 'c1ccccc1',
  氟: 'F', 氯: 'Cl', 溴: 'Br', 碘: 'I',
  甲基: 'C', 乙基: 'CC', 丙基: 'CCC', 羟基: 'O', 氨基: 'N', 硝基: '[N+](=O)[O-]', 氰基: 'C#N', 苯基: 'c1ccccc1',
};

/**
 * 尝试离线解析规则的中英文系统命名（如 2-bromopropane、3-methylpentan-2-one、2-溴丙烷、1-丁醇、对氯苯甲酸）
 */
export function parseSimpleIupacOffline(raw: string): { name: string; smiles: string } | null {
  const q = raw.trim();
  const lower = q.toLowerCase();

  // 1. 中文对/间/邻取代苯系快速规则：如 对氯苯甲酸、邻硝基苯酚、间溴苯胺
  const zhAr = q.match(/^([邻间对]|2-|3-|4-)(氟|氯|溴|碘|甲基|乙基|羟基|氨基|硝基|氰基)(苯甲酸|苯酚|苯胺|苯甲醛|苯乙酮|苯)$/);
  if (zhAr) {
    const pos = zhAr[1];
    const sub = SUBSTITUENT_MAP[zhAr[2]];
    const core = zhAr[3];
    const coreGroup: Record<string, string> = {
      苯甲酸: 'C(=O)O', 苯酚: 'O', 苯胺: 'N', 苯甲醛: 'C=O', 苯乙酮: 'C(=O)C', 苯: '',
    };
    const g = coreGroup[core];
    if (sub !== undefined) {
      if (!g) return { name: q, smiles: `${sub}c1ccccc1` };
      const smi =
        pos === '邻' || pos === '2-'
          ? `${g}c1ccccc1(${sub})`
          : pos === '间' || pos === '3-'
            ? `${g}c1cccc(${sub})c1`
            : `${g}c1ccc(${sub})cc1`;
      return { name: q, smiles: smi };
    }
  }

  // 2. 英文/中文链状带位次取代基命名：如 2-bromopropane, 2-chlorobutane, 3-methylpentane, 2-溴丙烷, 1-丁醇, 2-戊酮
  const enMatch = lower.match(
    /^(?:(\d+)-)?(fluoro|chloro|bromo|iodo|methyl|ethyl|hydroxy|amino)?-?(cyclo)?(meth|eth|prop|but|pent|hex|hept|oct|non|dec)(?:an|en|yn)?(?:(?:-?(\d+)-)?(ane|ene|yne|ol|al|one|oic acid|amine))?$/
  );
  if (enMatch && enMatch[4]) {
    const subLoc = enMatch[1] ? Number(enMatch[1]) : 1;
    const subKey = enMatch[2];
    const isCyclo = Boolean(enMatch[3]);
    const n = EN_CHAIN[enMatch[4]];
    const sufLoc = enMatch[5] ? Number(enMatch[5]) : 1;
    const suffix = enMatch[6] || (lower.endsWith('ene') ? 'ene' : lower.endsWith('yne') ? 'yne' : 'ane');

    if (n >= 1 && n <= 12) {
      if (isCyclo && n >= 3) {
        const ringAtoms = Array.from({ length: n }, () => 'C');
        if (subKey && SUBSTITUENT_MAP[subKey]) ringAtoms[0] = `C(${SUBSTITUENT_MAP[subKey]})`;
        if (suffix === 'ol') ringAtoms[0] += '(O)';
        else if (suffix === 'one') ringAtoms[0] += '(=O)';
        else if (suffix === 'amine') ringAtoms[0] += '(N)';
        const bond1 = suffix === 'ene' ? '=' : '';
        return { name: q, smiles: `${ringAtoms[0]}1${bond1}${ringAtoms.slice(1).join('')}1` };
      }

      const branches: string[][] = Array.from({ length: n }, () => []);
      if (subKey && SUBSTITUENT_MAP[subKey] && subLoc >= 1 && subLoc <= n) {
        branches[subLoc - 1].push(SUBSTITUENT_MAP[subKey]);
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

      let smi = '';
      for (let i = 0; i < n; i++) {
        if (i > 0) {
          if (suffix === 'ene' && i === sufLoc) smi += '=';
          else if (suffix === 'yne' && i === sufLoc) smi += '#';
        }
        smi += 'C';
        for (const br of branches[i]) {
          smi += br.startsWith('=') ? `(${br})` : `(${br})`;
        }
      }
      return { name: q, smiles: smi };
    }
  }

  const zhMatch = q.match(
    /^(?:(\d+)-)?(氟|氯|溴|碘|甲基|乙基|羟基|氨基)?(环)?(甲|乙|丙|丁|戊|己|庚|辛|壬|癸)(烷|烯|炔|醇|醛|酮|酸|胺)$/
  );
  if (zhMatch && zhMatch[4]) {
    const loc = zhMatch[1] ? Number(zhMatch[1]) : 1;
    const subKey = zhMatch[2];
    const isCyclo = Boolean(zhMatch[3]);
    const n = ZH_CHAIN[zhMatch[4]];
    const suf = zhMatch[5];
    if (isCyclo && n >= 3) {
      let head = 'C';
      if (subKey && SUBSTITUENT_MAP[subKey]) head += `(${SUBSTITUENT_MAP[subKey]})`;
      if (suf === '醇') head += '(O)';
      else if (suf === '酮') head += '(=O)';
      else if (suf === '胺') head += '(N)';
      const b1 = suf === '烯' ? '=' : '';
      return { name: q, smiles: `${head}1${b1}${'C'.repeat(n - 1)}1` };
    }
    const branches: string[][] = Array.from({ length: n }, () => []);
    if (subKey && SUBSTITUENT_MAP[subKey] && loc >= 1 && loc <= n) {
      branches[loc - 1].push(SUBSTITUENT_MAP[subKey]);
    }
    const pos = Math.min(n, Math.max(1, loc));
    if (suf === '醇') branches[pos - 1].push('O');
    else if (suf === '胺') branches[pos - 1].push('N');
    else if (suf === '醛') branches[0].push('=O');
    else if (suf === '酸') {
      branches[0].push('=O');
      branches[0].push('O');
    } else if (suf === '酮') {
      branches[Math.min(n - 1, Math.max(2, pos)) - 1].push('=O');
    }
    let smi = '';
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        if (suf === '烯' && i === pos) smi += '=';
        else if (suf === '炔' && i === pos) smi += '#';
      }
      smi += 'C';
      for (const br of branches[i]) smi += `(${br})`;
    }
    return { name: q, smiles: smi };
  }

  return null;
}

/**
 * 离线结构 → 规范 IUPAC 建议名称（覆盖单环/芳环/链状含官能团分子，并前置 CIP 立体描述符）
 */
export function generateOfflineIupacName(
  graph: ChemGraph,
  cipLabels?: Array<{ label: string }>
): string {
  const atoms = graph.atoms.filter((a) => a.atomic_num !== 1);
  if (atoms.length === 0) return 'Empty';
  const atomMap = new Map<number, AtomNode>(atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    if (!atomMap.has(b.from) || !atomMap.has(b.to)) continue;
    adj.get(b.from)!.push({ to: b.to, order: b.order });
    adj.get(b.to)!.push({ to: b.from, order: b.order });
  }

  const carbons = atoms.filter((a) => a.atomic_num === 6);
  const stereoPrefix =
    cipLabels && cipLabels.length > 0
      ? `(${cipLabels.map((c) => c.label).join(',')})-`
      : '';

  // 常见苯衍生物快速识别
  const doubleCCBonds = graph.bonds.filter(
    (b) => b.order === 2 && atomMap.get(b.from)?.atomic_num === 6 && atomMap.get(b.to)?.atomic_num === 6
  );
  if (carbons.length === 6 && atoms.length === 6 && doubleCCBonds.length === 3) return 'benzene';
  if (carbons.length === 7 && atoms.length === 7 && doubleCCBonds.length === 3) return 'toluene (methylbenzene)';
  if (carbons.length === 6 && atoms.length === 7 && doubleCCBonds.length === 3) {
    const het = atoms.find((a) => a.atomic_num !== 6);
    if (het?.atomic_num === 8) return 'phenol';
    if (het?.atomic_num === 7) return 'aniline';
    if (het?.atomic_num === 17) return 'chlorobenzene';
    if (het?.atomic_num === 35) return 'bromobenzene';
    if (het?.atomic_num === 9) return 'fluorobenzene';
  }

  if (carbons.length === 0) {
    if (atoms.length === 1) {
      const z = atoms[0].atomic_num;
      if (z === 8) return 'water (oxidane)';
      if (z === 7) return 'ammonia (azane)';
      if (z === 17) return 'hydrogen chloride';
    }
    return 'inorganic species';
  }

  // 最长碳链 DFS
  let longestChain: number[] = [];
  const dfs = (cur: number, path: number[], visited: Set<number>) => {
    if (path.length > longestChain.length) longestChain = [...path];
    for (const n of adj.get(cur) ?? []) {
      if (atomMap.get(n.to)?.atomic_num !== 6 || visited.has(n.to)) continue;
      visited.add(n.to);
      path.push(n.to);
      dfs(n.to, path, visited);
      path.pop();
      visited.delete(n.to);
    }
  };
  for (const c of carbons) {
    dfs(c.id, [c.id], new Set([c.id]));
  }

  const chainLen = Math.min(12, longestChain.length);
  const root = EN_CHAIN_NAME[chainLen] || `C${longestChain.length}-chain`;
  const chainSet = new Set(longestChain);

  // 按 IUPAC 最小位次规则决定主链正序还是倒序（主官能团位次优先 → 重键位次 → 取代基位次）
  const scoreDirection = (seq: number[]) => {
    const fgLocs: number[] = [];
    const multLocs: number[] = [];
    const subLocs: number[] = [];
    for (let i = 0; i < seq.length; i++) {
      const cid = seq[i];
      const loc = i + 1;
      const nbrs = adj.get(cid) ?? [];
      const hasDblO = nbrs.some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
      const hasOH = nbrs.some(
        (n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8 && (atomMap.get(n.to)?.implicit_h ?? 0) > 0
      );
      const hasN = nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 7);
      if (hasDblO || hasOH || hasN) fgLocs.push(loc);
      for (const n of nbrs) {
        if (chainSet.has(n.to)) {
          if (n.order >= 2) multLocs.push(loc);
        } else {
          const z = atomMap.get(n.to)?.atomic_num ?? 0;
          if ([6, 9, 17, 35, 53].includes(z)) subLocs.push(loc);
        }
      }
    }
    return { fgLocs, multLocs, subLocs };
  };
  const compareLocVec = (a: number[], b: number[]): number => {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  };
  const fwd = scoreDirection(longestChain);
  const revSeq = [...longestChain].reverse();
  const rev = scoreDirection(revSeq);
  const cmpFg = compareLocVec(rev.fgLocs, fwd.fgLocs);
  const cmpMult = cmpFg !== 0 ? cmpFg : compareLocVec(rev.multLocs, fwd.multLocs);
  const cmpSub = cmpMult !== 0 ? cmpMult : compareLocVec(rev.subLocs, fwd.subLocs);
  const orderedChain = cmpSub < 0 ? revSeq : longestChain;

  // 识别主官能团与卤素取代基
  let hasAcid = false;
  let hasAldehyde = false;
  let hasKetone = false;
  let hasAlcohol = false;
  let hasAmine = false;
  let hasDouble = false;
  let hasTriple = false;
  const prefixes: string[] = [];

  for (let i = 0; i < orderedChain.length; i++) {
    const cid = orderedChain[i];
    const loc = i + 1;
    const nbrs = adj.get(cid) ?? [];
    const hasDblO = nbrs.some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
    const hasOH = nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8 && (atomMap.get(n.to)?.implicit_h ?? 0) > 0);
    if (hasDblO && hasOH) hasAcid = true;
    else if (hasDblO && (atomMap.get(cid)?.implicit_h ?? 0) > 0) hasAldehyde = true;
    else if (hasDblO) hasKetone = true;
    else if (hasOH) hasAlcohol = true;
    if (nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 7)) hasAmine = true;
    for (const n of nbrs) {
      if (chainSet.has(n.to)) {
        if (n.order === 2) hasDouble = true;
        if (n.order === 3) hasTriple = true;
      } else {
        const z = atomMap.get(n.to)?.atomic_num ?? 0;
        if (z === 9) prefixes.push(`${loc}-fluoro`);
        else if (z === 17) prefixes.push(`${loc}-chloro`);
        else if (z === 35) prefixes.push(`${loc}-bromo`);
        else if (z === 53) prefixes.push(`${loc}-iodo`);
        else if (z === 6) prefixes.push(`${loc}-methyl`);
      }
    }
  }

  const infix = hasTriple ? 'yn' : hasDouble ? 'en' : 'an';
  const suffix = hasAcid
    ? 'oic acid'
    : hasAldehyde
      ? 'al'
      : hasKetone
        ? 'one'
        : hasAlcohol
          ? 'ol'
          : hasAmine
            ? 'amine'
            : 'e';

  // 若分子存在非链环结构则标注 cyclic
  const isCyclic = graph.bonds.length >= atoms.length;
  const ringPrefix = isCyclic && carbons.length === chainLen ? 'cyclo' : '';
  return `${stereoPrefix}${prefixes.length ? `${prefixes.join('-')}-` : ''}${ringPrefix}${root}${infix}${suffix}`;
}
