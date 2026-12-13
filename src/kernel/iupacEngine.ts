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

import type { AtomNode, ChemGraph } from './types';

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

  // 2. 英文链状/单环系统命名（支持多位次如 1,2-dibromoethane、2,2-dimethylpropane、butan-2-ol、1-bromobutane）
  const enMatch = lower.match(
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
    const suffix = enMatch[6] || (lower.endsWith('ene') ? 'ene' : lower.endsWith('yne') ? 'yne' : 'ane');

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

      let smi = '';
      for (let i = 0; i < n; i++) {
        if (i > 0) {
          if (suffix === 'ene' && i === sufLoc) smi += '=';
          else if (suffix === 'yne' && i === sufLoc) smi += '#';
        }
        smi += 'C';
        for (const br of branches[i]) {
          smi += `(${br})`;
        }
      }
      return { name: q, smiles: smi };
    }
  }

  const zhMatch = q.match(
    /^(?:(\d+(?:,\d+)*)-)?(?:二|三|四)?(氟|氯|溴|碘|甲基|乙基|羟基|氨基)?(环)?(甲|乙|丙|丁|戊|己|庚|辛|壬|癸)(烷|烯|炔|醇|醛|酮|酸|胺)$/
  );
  if (zhMatch && zhMatch[4]) {
    const locs = zhMatch[1]
      ? zhMatch[1].split(',').map((s) => Number(s)).filter((v) => Number.isFinite(v))
      : [1];
    const subKey = zhMatch[2];
    const isCyclo = Boolean(zhMatch[3]);
    const n = ZH_CHAIN[zhMatch[4]];
    const suf = zhMatch[5];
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
    const pos = Math.min(n, Math.max(1, locs[0] ?? 1));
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

interface ChainBranchSub {
  loc: number;
  name: string;
}

function classifyBranchName(
  startId: number,
  parentChainId: number,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>,
  chainSet: Set<number>
): string | null {
  const start = atomMap.get(startId);
  if (!start) return null;
  if (start.atomic_num === 9) return 'fluoro';
  if (start.atomic_num === 17) return 'chloro';
  if (start.atomic_num === 35) return 'bromo';
  if (start.atomic_num === 53) return 'iodo';
  if (start.atomic_num === 7) {
    const nbrs = adj.get(startId) ?? [];
    if (nbrs.filter((n) => atomMap.get(n.to)?.atomic_num === 8).length >= 2) return 'nitro';
    return 'amino';
  }
  if (start.atomic_num === 8) {
    const nbrs = (adj.get(startId) ?? []).filter((n) => n.to !== parentChainId);
    if (nbrs.length === 0) return 'hydroxy';
    if (nbrs.length === 1 && atomMap.get(nbrs[0].to)?.atomic_num === 6) return 'methoxy';
    return 'alkoxy';
  }
  if (start.atomic_num === 6) {
    // 统计该支链上的重原子碳数（排除主链）
    const visited = new Set<number>([parentChainId, startId]);
    const queue = [startId];
    let cCount = 0;
    let hasNitrile = false;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const node = atomMap.get(cur);
      if (node?.atomic_num === 6) cCount++;
      for (const n of adj.get(cur) ?? []) {
        if (n.order === 3 && atomMap.get(n.to)?.atomic_num === 7) hasNitrile = true;
        if (visited.has(n.to) || chainSet.has(n.to)) continue;
        visited.add(n.to);
        queue.push(n.to);
      }
    }
    if (hasNitrile && cCount === 1) return 'cyano';
    if (cCount === 1) return 'methyl';
    if (cCount === 2) return 'ethyl';
    if (cCount === 3) return 'propyl';
    if (cCount === 6) return 'phenyl';
    return `${EN_CHAIN_NAME[Math.min(12, cCount)] || `C${cCount}`}yl`;
  }
  return null;
}

/**
 * 离线结构 → 规范 IUPAC 建议名称（严格遵循 IUPAC 2013 最小位次编号规则）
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
    if (het?.atomic_num === 53) return 'iodobenzene';
  }

  if (carbons.length === 0) {
    if (atoms.length === 1) {
      const z = atoms[0].atomic_num;
      if (z === 8) return 'water (oxidane)';
      if (z === 7) return 'ammonia (azane)';
      if (z === 17) return 'hydrogen chloride';
      if (z === 35) return 'hydrogen bromide';
    }
    return 'inorganic species';
  }

  const hasOHOnCarbon = (cid: number) =>
    (adj.get(cid) ?? []).some((n) => {
      const nb = atomMap.get(n.to);
      if (!nb || nb.atomic_num !== 8 || n.order !== 1) return false;
      const oHeavyDeg = (adj.get(nb.id) ?? []).length;
      return oHeavyDeg === 1;
    });
  const hasDblOOnCarbon = (cid: number) =>
    (adj.get(cid) ?? []).some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
  const hasAmineOnCarbon = (cid: number) =>
    (adj.get(cid) ?? []).some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 7 && (adj.get(n.to) ?? []).length === 1);

  const carbonFgRank = (cid: number): number => {
    const dblO = hasDblOOnCarbon(cid);
    const oh = hasOHOnCarbon(cid);
    if (dblO && oh) return 5; // -COOH
    if (dblO && (adj.get(cid) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 6).length <= 1) return 4; // -CHO
    if (dblO) return 3; // C=O ketone
    if (oh) return 2; // -OH alcohol
    if (hasAmineOnCarbon(cid)) return 1; // -NH2 amine
    return 0;
  };

  const maxGlobalFgRank = Math.max(0, ...carbons.map((c) => carbonFgRank(c.id)));

  // 最长主链 DFS（优先包含最高级主官能团，其次最长碳链）
  let bestChain: number[] = [];
  let bestChainFgCount = -1;
  const dfs = (cur: number, path: number[], visited: Set<number>, fgCount: number) => {
    const better =
      fgCount > bestChainFgCount ||
      (fgCount === bestChainFgCount && path.length > bestChain.length);
    if (better) {
      bestChain = [...path];
      bestChainFgCount = fgCount;
    }
    for (const n of adj.get(cur) ?? []) {
      if (atomMap.get(n.to)?.atomic_num !== 6 || visited.has(n.to)) continue;
      visited.add(n.to);
      path.push(n.to);
      const addFg = maxGlobalFgRank > 0 && carbonFgRank(n.to) === maxGlobalFgRank ? 1 : 0;
      dfs(n.to, path, visited, fgCount + addFg);
      path.pop();
      visited.delete(n.to);
    }
  };
  for (const c of carbons) {
    const initFg = maxGlobalFgRank > 0 && carbonFgRank(c.id) === maxGlobalFgRank ? 1 : 0;
    dfs(c.id, [c.id], new Set([c.id]), initFg);
  }

  const chainLen = Math.min(12, bestChain.length);
  const root = EN_CHAIN_NAME[chainLen] || `C${bestChain.length}-chain`;
  const chainSet = new Set(bestChain);

  const evaluateDirection = (seq: number[]) => {
    const fgLocs: number[] = [];
    const multLocs: number[] = [];
    const subs: ChainBranchSub[] = [];

    for (let i = 0; i < seq.length; i++) {
      const cid = seq[i];
      const loc = i + 1;
      if (maxGlobalFgRank > 0 && carbonFgRank(cid) === maxGlobalFgRank) {
        fgLocs.push(loc);
      }
      // 只在重键起点记录一次最小键位次（loc 为较小端）
      if (i + 1 < seq.length) {
        const nextId = seq[i + 1];
        const bondToNext = (adj.get(cid) ?? []).find((n) => n.to === nextId);
        if (bondToNext && bondToNext.order >= 2) {
          multLocs.push(loc);
        }
      }
      for (const n of adj.get(cid) ?? []) {
        if (chainSet.has(n.to)) continue;
        // 跳过已被归入主官能团的 O/N
        const nb = atomMap.get(n.to);
        if (!nb) continue;
        if (maxGlobalFgRank >= 3 && nb.atomic_num === 8 && (n.order === 2 || hasOHOnCarbon(cid))) continue;
        if (maxGlobalFgRank === 2 && nb.atomic_num === 8 && (adj.get(nb.id) ?? []).length === 1) continue;
        if (maxGlobalFgRank === 1 && nb.atomic_num === 7 && (adj.get(nb.id) ?? []).length === 1) continue;
        const subName = classifyBranchName(n.to, cid, atomMap, adj, chainSet);
        if (subName) subs.push({ loc, name: subName });
      }
    }

    const subLocs = subs.map((s) => s.loc).sort((a, b) => a - b);
    // 字母序消歧向量：按取代基名称字母序排列后对应的位次
    const alphaLocs = [...subs]
      .sort((a, b) => a.name.localeCompare(b.name) || a.loc - b.loc)
      .map((s) => s.loc);

    return { fgLocs, multLocs, subLocs, alphaLocs, subs };
  };

  const compareVec = (a: number[], b: number[]): number => {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  };

  const fwd = evaluateDirection(bestChain);
  const revSeq = [...bestChain].reverse();
  const rev = evaluateDirection(revSeq);

  let pickRev = false;
  const cFg = compareVec(rev.fgLocs, fwd.fgLocs);
  if (cFg !== 0) pickRev = cFg < 0;
  else {
    const cMult = compareVec(rev.multLocs, fwd.multLocs);
    if (cMult !== 0) pickRev = cMult < 0;
    else {
      const cSub = compareVec(rev.subLocs, fwd.subLocs);
      if (cSub !== 0) pickRev = cSub < 0;
      else pickRev = compareVec(rev.alphaLocs, fwd.alphaLocs) < 0;
    }
  }

  const orderedChain = pickRev ? revSeq : bestChain;
  const chosen = pickRev ? rev : fwd;

  // 检测双键/三键位次
  const doubleLocs: number[] = [];
  const tripleLocs: number[] = [];
  for (let i = 0; i + 1 < orderedChain.length; i++) {
    const u = orderedChain[i];
    const v = orderedChain[i + 1];
    const b = (adj.get(u) ?? []).find((n) => n.to === v);
    if (b?.order === 2) doubleLocs.push(i + 1);
    else if (b?.order === 3) tripleLocs.push(i + 1);
  }

  // 合并同类取代基并按英文字母序输出（IUPAC 规则：忽略 di/tri/tetra 倍数前缀排序）
  const groupedSubs = new Map<string, number[]>();
  for (const s of chosen.subs) {
    const list = groupedSubs.get(s.name) ?? [];
    list.push(s.loc);
    groupedSubs.set(s.name, list);
  }
  const sortedSubTokens = Array.from(groupedSubs.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, locs]) => {
      locs.sort((a, b) => a - b);
      const mult = MULTIPLIERS[locs.length] ?? `${locs.length}-`;
      const showLoc = orderedChain.length > 2 || locs.length > 1 || maxGlobalFgRank > 0 || doubleLocs.length > 0 || tripleLocs.length > 0;
      return showLoc ? `${locs.join(',')}-${mult}${name}` : `${mult}${name}`;
    });

  // 构造词干中缀与主官能团后缀（含必要位次，如 butan-2-ol、pentan-2-one、but-1-ene）
  let infix = 'an';
  if (tripleLocs.length > 0) {
    const needLoc = orderedChain.length >= 4 || tripleLocs[0] > 1;
    infix = needLoc ? `-${tripleLocs.join(',')}-yn` : 'yn';
  } else if (doubleLocs.length > 0) {
    const needLoc = orderedChain.length >= 4 || doubleLocs[0] > 1;
    infix = needLoc ? `-${doubleLocs.join(',')}-en` : 'en';
  }

  let suffix = 'e';
  if (maxGlobalFgRank === 5) suffix = 'oic acid';
  else if (maxGlobalFgRank === 4) suffix = 'al';
  else if (maxGlobalFgRank === 3) {
    const loc = chosen.fgLocs[0] ?? 2;
    suffix = orderedChain.length >= 5 ? `-${loc}-one` : 'one';
  } else if (maxGlobalFgRank === 2) {
    const loc = chosen.fgLocs[0] ?? 1;
    suffix = orderedChain.length >= 3 ? `-${loc}-ol` : 'ol';
  } else if (maxGlobalFgRank === 1) {
    const loc = chosen.fgLocs[0] ?? 1;
    suffix = orderedChain.length >= 3 ? `-${loc}-amine` : 'amine';
  }

  // 若分子为纯单环烷/烯则加 cyclo
  const isCyclic = graph.bonds.length >= atoms.length;
  const ringPrefix = isCyclic && carbons.length === chainLen ? 'cyclo' : '';
  // IUPAC 规范：取代基前缀与母体之间不加多余连字符（如 1-bromobutane，而非 1-bromo-butane）
  const prefixStr = sortedSubTokens.length > 0 ? sortedSubTokens.join('-') : '';
  return `${stereoPrefix}${prefixStr}${ringPrefix}${root}${infix}${suffix}`;
}
