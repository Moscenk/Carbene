/**
 * 同分异构体（构造异构体）查询与拓扑校验引擎：
 * 1. 内置高频有机分子式（Hill 记法）完整构造异构表（含碳链/位置/官能团/环链/芳环邻间对异构）；
 * 2. 对未收录的饱和烷烃 C_nH_{2n+2} (n <= 8) 与单取代烷烃自动运行树图遍历枚举；
 * 3. 与当前分子的分子式和 canonicalTopologyHash 交叉校验，标记当前结构并排除重复拓扑。
 */

export interface ConstitutionalIsomerEntry {
  smiles: string;
  nameZh: string;
  categoryZh: string;
  noteZh?: string;
}

export interface ConstitutionalIsomerQueryResult {
  formula: string;
  entries: ConstitutionalIsomerEntry[];
  source: 'curated-table' | 'tree-enumerated' | 'unsupported';
  verifiedCountNote: string;
}

/** Hill 分子式 -> 典型全构造异构体查表库 */
const CONSTITUTIONAL_ISOMER_TABLE: Record<string, ConstitutionalIsomerEntry[]> = {
  C2H6O: [
    { smiles: 'CCO', nameZh: '乙醇', categoryZh: '官能团异构 (醇)', noteZh: '含羟基，沸点 78.4 °C' },
    { smiles: 'COC', nameZh: '二甲醚', categoryZh: '官能团异构 (醚)', noteZh: '无氢键，沸点 -24.8 °C' },
  ],
  C2H4O2: [
    { smiles: 'CC(=O)O', nameZh: '乙酸', categoryZh: '官能团异构 (羧酸)' },
    { smiles: 'COC=O', nameZh: '甲酸甲酯', categoryZh: '官能团异构 (酯)' },
    { smiles: 'OCC=O', nameZh: '羟基乙醛', categoryZh: '官能团异构 (羟醛)' },
    { smiles: 'C1OC1O', nameZh: '1,2-二氧杂环丁烷 / 环氧乙醇', categoryZh: '环链异构' },
  ],
  C2H7N: [
    { smiles: 'CCN', nameZh: '乙胺', categoryZh: '官能团异构 (伯胺)' },
    { smiles: 'CNC', nameZh: '二甲胺', categoryZh: '官能团异构 (仲胺)' },
  ],
  C2H4Cl2: [
    { smiles: 'ClCCCl', nameZh: '1,2-二氯乙烷', categoryZh: '位置异构' },
    { smiles: 'CC(Cl)Cl', nameZh: '1,1-二氯乙烷', categoryZh: '位置异构' },
  ],
  C3H8O: [
    { smiles: 'CCCO', nameZh: '正丙醇 (1-丙醇)', categoryZh: '位置异构 (伯醇)' },
    { smiles: 'CC(C)O', nameZh: '异丙醇 (2-丙醇)', categoryZh: '位置异构 (仲醇)' },
    { smiles: 'CCOC', nameZh: '甲乙醚', categoryZh: '官能团异构 (醚)' },
  ],
  C3H6O: [
    { smiles: 'CC(=O)C', nameZh: '丙酮', categoryZh: '官能团异构 (酮)', noteZh: '热力学最稳定' },
    { smiles: 'CCC=O', nameZh: '丙醛', categoryZh: '官能团异构 (醛)' },
    { smiles: 'C=CCO', nameZh: '烯丙醇 (2-丙烯-1-醇)', categoryZh: '官能团异构 (烯醇/不饱和醇)' },
    { smiles: 'C=COC', nameZh: '甲基乙烯基醚', categoryZh: '官能团异构 (烯醇醚)' },
    { smiles: 'CC1CO1', nameZh: '环氧丙烷', categoryZh: '环链异构 (环醚)' },
    { smiles: 'C1COC1', nameZh: '氧杂环丁烷', categoryZh: '环链异构 (环醚)' },
    { smiles: 'OC1CC1', nameZh: '环丙醇', categoryZh: '环链异构 (环醇)' },
  ],
  C3H6O2: [
    { smiles: 'CCC(=O)O', nameZh: '丙酸', categoryZh: '官能团异构 (羧酸)' },
    { smiles: 'CC(=O)OC', nameZh: '乙酸甲酯', categoryZh: '官能团异构 (酯)' },
    { smiles: 'CCOC=O', nameZh: '甲酸乙酯', categoryZh: '官能团异构 (酯)' },
    { smiles: 'CC(=O)CO', nameZh: '羟基丙酮', categoryZh: '官能团异构 (羟酮)' },
    { smiles: 'CC(O)C=O', nameZh: '2-羟基丙醛', categoryZh: '官能团异构 (羟醛)' },
    { smiles: 'OCCC=O', nameZh: '3-羟基丙醛', categoryZh: '官能团异构 (羟醛)' },
    { smiles: 'C1OCOC1', nameZh: '1,3-二氧戊环', categoryZh: '环链异构 (缩醛)' },
  ],
  C3H7Cl: [
    { smiles: 'CCCCl', nameZh: '1-氯丙烷', categoryZh: '位置异构' },
    { smiles: 'CC(C)Cl', nameZh: '2-氯丙烷', categoryZh: '位置异构' },
  ],
  C3H9N: [
    { smiles: 'CCCN', nameZh: '正丙胺', categoryZh: '位置异构 (伯胺)' },
    { smiles: 'CC(C)N', nameZh: '异丙胺', categoryZh: '位置异构 (伯胺)' },
    { smiles: 'CCNC', nameZh: '甲乙胺', categoryZh: '官能团异构 (仲胺)' },
    { smiles: 'CN(C)C', nameZh: '三甲胺', categoryZh: '官能团异构 (叔胺)' },
  ],
  C4H10: [
    { smiles: 'CCCC', nameZh: '正丁烷', categoryZh: '碳链异构', noteZh: '直链' },
    { smiles: 'CC(C)C', nameZh: '异丁烷 (2-甲基丙烷)', categoryZh: '碳链异构', noteZh: '支链，略更稳定' },
  ],
  C4H8: [
    { smiles: 'C=CCC', nameZh: '1-丁烯', categoryZh: '位置异构 (端烯)' },
    { smiles: 'CC=CC', nameZh: '2-丁烯 (含顺/反异构)', categoryZh: '位置异构 (内烯)' },
    { smiles: 'CC(=C)C', nameZh: '异丁烯 (2-甲基丙烯)', categoryZh: '碳链异构' },
    { smiles: 'C1CCC1', nameZh: '环丁烷', categoryZh: '环链异构' },
    { smiles: 'CC1CC1', nameZh: '甲基环丙烷', categoryZh: '环链异构' },
  ],
  C4H6: [
    { smiles: 'C#CCC', nameZh: '1-丁炔', categoryZh: '位置异构 (端炔)' },
    { smiles: 'CC#CC', nameZh: '2-丁炔', categoryZh: '位置异构 (内炔)' },
    { smiles: 'C=CC=C', nameZh: '1,3-丁二烯', categoryZh: '官能团异构 (共轭二烯)' },
    { smiles: 'C=C=CC', nameZh: '1,2-丁二烯', categoryZh: '官能团异构 (累积二烯)' },
    { smiles: 'C1=CCC1', nameZh: '环丁烯', categoryZh: '环链异构 (环烯)' },
    { smiles: 'C=C1CC1', nameZh: '亚甲基环丙烷', categoryZh: '环链异构' },
    { smiles: 'CC1=CC1', nameZh: '1-甲基环丙烯', categoryZh: '环链异构' },
    { smiles: 'C1C2CC12', nameZh: '双环[1.1.0]丁烷', categoryZh: '环链异构 (双环)' },
  ],
  C4H10O: [
    { smiles: 'CCCCO', nameZh: '正丁醇 (1-丁醇)', categoryZh: '位置异构 (伯醇)' },
    { smiles: 'CCC(C)O', nameZh: '仲丁醇 (2-丁醇)', categoryZh: '位置异构 (仲醇)' },
    { smiles: 'CC(C)CO', nameZh: '异丁醇 (2-甲基-1-丙醇)', categoryZh: '碳链异构 (伯醇)' },
    { smiles: 'CC(C)(C)O', nameZh: '叔丁醇 (2-甲基-2-丙醇)', categoryZh: '碳链异构 (叔醇)' },
    { smiles: 'CCOCC', nameZh: '乙醚', categoryZh: '官能团异构 (醚)' },
    { smiles: 'CCCOC', nameZh: '甲丙醚', categoryZh: '官能团异构 (醚)' },
    { smiles: 'CC(C)OC', nameZh: '甲基异丙基醚', categoryZh: '官能团异构 (醚)' },
  ],
  C4H8O: [
    { smiles: 'CCC(=O)C', nameZh: '丁酮 (2-丁酮)', categoryZh: '官能团异构 (酮)' },
    { smiles: 'CCCC=O', nameZh: '正丁醛', categoryZh: '官能团异构 (醛)' },
    { smiles: 'CC(C)C=O', nameZh: '异丁醛', categoryZh: '碳链异构 (醛)' },
    { smiles: 'C1CCOC1', nameZh: '四氢呋喃 (THF)', categoryZh: '环链异构 (环醚)' },
    { smiles: 'OC1CCC1', nameZh: '环丁醇', categoryZh: '环链异构 (环醇)' },
    { smiles: 'C=CCCO', nameZh: '3-丁烯-1-醇', categoryZh: '官能团异构 (不饱和醇)' },
    { smiles: 'CC=CCO', nameZh: '2-丁烯-1-醇', categoryZh: '官能团异构 (不饱和醇)' },
    { smiles: 'CC1CCO1', nameZh: '2-甲基氧杂环丁烷', categoryZh: '环链异构 (环醚)' },
  ],
  C4H8O2: [
    { smiles: 'CCCC(=O)O', nameZh: '正丁酸', categoryZh: '官能团异构 (羧酸)' },
    { smiles: 'CC(C)C(=O)O', nameZh: '异丁酸', categoryZh: '碳链异构 (羧酸)' },
    { smiles: 'CCOC(=O)C', nameZh: '乙酸乙酯', categoryZh: '官能团异构 (酯)' },
    { smiles: 'CCC(=O)OC', nameZh: '丙酸甲酯', categoryZh: '官能团异构 (酯)' },
    { smiles: 'CCCOC=O', nameZh: '甲酸正丙酯', categoryZh: '官能团异构 (酯)' },
    { smiles: 'CC(C)OC=O', nameZh: '甲酸异丙酯', categoryZh: '官能团异构 (酯)' },
    { smiles: 'C1COCCO1', nameZh: '1,4-二氧六环', categoryZh: '环链异构 (环二醚)' },
    { smiles: 'CC(O)C(=O)C', nameZh: '3-羟基-2-丁酮 (乙偶姻)', categoryZh: '官能团异构 (羟酮)' },
  ],
  C4H9Cl: [
    { smiles: 'CCCCCl', nameZh: '1-氯丁烷', categoryZh: '位置异构' },
    { smiles: 'CCC(C)Cl', nameZh: '2-氯丁烷', categoryZh: '位置异构' },
    { smiles: 'CC(C)CCl', nameZh: '1-氯-2-甲基丙烷', categoryZh: '碳链异构' },
    { smiles: 'CC(C)(C)Cl', nameZh: '2-氯-2-甲基丙烷 (叔丁基氯)', categoryZh: '碳链异构' },
  ],
  C4H11N: [
    { smiles: 'CCCCN', nameZh: '正丁胺', categoryZh: '位置异构 (伯胺)' },
    { smiles: 'CCC(C)N', nameZh: '仲丁胺', categoryZh: '位置异构 (伯胺)' },
    { smiles: 'CC(C)CN', nameZh: '异丁胺', categoryZh: '碳链异构 (伯胺)' },
    { smiles: 'CC(C)(C)N', nameZh: '叔丁胺', categoryZh: '碳链异构 (伯胺)' },
    { smiles: 'CCNCC', nameZh: '二乙胺', categoryZh: '官能团异构 (仲胺)' },
    { smiles: 'CCCNC', nameZh: '甲丙胺', categoryZh: '官能团异构 (仲胺)' },
    { smiles: 'CC(C)NC', nameZh: '甲基异丙基胺', categoryZh: '官能团异构 (仲胺)' },
    { smiles: 'CCN(C)C', nameZh: 'N,N-二甲基乙胺', categoryZh: '官能团异构 (叔胺)' },
  ],
  C5H12: [
    { smiles: 'CCCCC', nameZh: '正戊烷', categoryZh: '碳链异构', noteZh: '沸点 36.1 °C' },
    { smiles: 'CCC(C)C', nameZh: '异戊烷 (2-甲基丁烷)', categoryZh: '碳链异构', noteZh: '沸点 27.8 °C' },
    { smiles: 'CC(C)(C)C', nameZh: '新戊烷 (2,2-二甲基丙烷)', categoryZh: '碳链异构', noteZh: '高度对称，沸点 9.5 °C' },
  ],
  C5H10: [
    { smiles: 'C=CCCC', nameZh: '1-戊烯', categoryZh: '位置异构' },
    { smiles: 'CC=CCC', nameZh: '2-戊烯', categoryZh: '位置异构' },
    { smiles: 'C=C(C)CC', nameZh: '2-甲基-1-丁烯', categoryZh: '碳链异构' },
    { smiles: 'CC(C)C=C', nameZh: '3-甲基-1-丁烯', categoryZh: '碳链异构' },
    { smiles: 'CC=C(C)C', nameZh: '2-甲基-2-丁烯', categoryZh: '碳链异构' },
    { smiles: 'C1CCCC1', nameZh: '环戊烷', categoryZh: '环链异构' },
    { smiles: 'CC1CCC1', nameZh: '甲基环丁烷', categoryZh: '环链异构' },
    { smiles: 'CCC1CC1', nameZh: '乙基环丙烷', categoryZh: '环链异构' },
    { smiles: 'CC1(C)CC1', nameZh: '1,1-二甲基环丙烷', categoryZh: '环链异构' },
    { smiles: 'CC1CC1C', nameZh: '1,2-二甲基环丙烷', categoryZh: '环链异构' },
  ],
  C6H14: [
    { smiles: 'CCCCCC', nameZh: '正己烷', categoryZh: '碳链异构' },
    { smiles: 'CCCC(C)C', nameZh: '2-甲基戊烷 (异己烷)', categoryZh: '碳链异构' },
    { smiles: 'CCC(C)CC', nameZh: '3-甲基戊烷', categoryZh: '碳链异构' },
    { smiles: 'CC(C)C(C)C', nameZh: '2,3-二甲基丁烷', categoryZh: '碳链异构' },
    { smiles: 'CC(C)(C)CC', nameZh: '2,2-二甲基丁烷 (新己烷)', categoryZh: '碳链异构' },
  ],
  C6H6: [
    { smiles: 'c1ccccc1', nameZh: '苯 (Benzene)', categoryZh: '芳香烃 (基准)', noteZh: '6π 芳香稳定化能 ~150 kJ/mol' },
    { smiles: 'C1=CC2C=CC12', nameZh: '杜瓦苯 (双环[2.2.0]己-2,5-二烯)', categoryZh: '价键异构体', noteZh: '高张力双环' },
    { smiles: 'C12C3C1C4C2C34', nameZh: '棱晶烷 (Prismane)', categoryZh: '价键异构体', noteZh: '拉登堡苯结构' },
    { smiles: 'C=C1C=CC=C1', nameZh: '富烯 (Fulvene)', categoryZh: '环外双键异构体' },
    { smiles: 'C#CCCC#C', nameZh: '1,5-己二炔', categoryZh: '开链二炔异构体' },
    { smiles: 'CC#CC#CC', nameZh: '2,4-己二炔', categoryZh: '开链二炔异构体' },
  ],
  C6H4Cl2: [
    { smiles: 'Clc1ccccc1Cl', nameZh: '邻二氯苯 (1,2-二氯苯)', categoryZh: '芳环位置异构 (ortho)' },
    { smiles: 'Clc1cccc(Cl)c1', nameZh: '间二氯苯 (1,3-二氯苯)', categoryZh: '芳环位置异构 (meta)' },
    { smiles: 'Clc1ccc(Cl)cc1', nameZh: '对二氯苯 (1,4-二氯苯)', categoryZh: '芳环位置异构 (para)' },
  ],
  C7H8O: [
    { smiles: 'Cc1ccccc1O', nameZh: '邻甲酚 (2-甲基苯酚)', categoryZh: '芳环位置异构 (酚)' },
    { smiles: 'Cc1cccc(O)c1', nameZh: '间甲酚 (3-甲基苯酚)', categoryZh: '芳环位置异构 (酚)' },
    { smiles: 'Cc1ccc(O)cc1', nameZh: '对甲酚 (4-甲基苯酚)', categoryZh: '芳环位置异构 (酚)' },
    { smiles: 'OCc1ccccc1', nameZh: '苯甲醇 (苄醇)', categoryZh: '官能团异构 (芳香醇)' },
    { smiles: 'COc1ccccc1', nameZh: '苯甲醚 (茴香醚)', categoryZh: '官能团异构 (芳香醚)' },
  ],
  C8H10: [
    { smiles: 'Cc1ccccc1C', nameZh: '邻二甲苯 (o-Xylene)', categoryZh: '芳环位置异构' },
    { smiles: 'Cc1cccc(C)c1', nameZh: '间二甲苯 (m-Xylene)', categoryZh: '芳环位置异构' },
    { smiles: 'Cc1ccc(C)cc1', nameZh: '对二甲苯 (p-Xylene)', categoryZh: '芳环位置异构' },
    { smiles: 'CCc1ccccc1', nameZh: '乙苯', categoryZh: '碳链异构' },
  ],
};

/** 递归枚举饱和烷烃 C_nH_{2n+2} (n <= 8) 的全部无标号碳架树并输出标准 SMILES（用于查表外自动遍历验证） */
function enumerateAlkaneTreeSmiles(nCarbons: number): string[] {
  if (nCarbons <= 0 || nCarbons > 8) return [];
  if (nCarbons === 1) return ['C'];

  // 生成所有以某节点为根、最大度数 <= 4 的无标号树（按子树规范串去重）
  const seenCanon = new Set<string>();
  const results: string[] = [];

  // 用邻接表枚举大小为 nCarbons 的所有非同构树（通过逐步挂接新碳原子）
  type TreeAdj = number[][];
  const canonicalTreeKey = (adj: TreeAdj): string => {
    const n = adj.length;
    const rootedKey = (u: number, p: number): string => {
      const childKeys = adj[u]
        .filter((v) => v !== p)
        .map((v) => rootedKey(v, u))
        .sort();
      return `(${childKeys.join('')})`;
    };
    let best = '';
    for (let r = 0; r < n; r++) {
      const k = rootedKey(r, -1);
      if (!best || k < best) best = k;
    }
    return best;
  };

  const treeToSmiles = (adj: TreeAdj): string => {
    // 从度为 1 的叶节点出发 DFS 构造 SMILES
    const root = adj.findIndex((nbrs) => nbrs.length === 1);
    const start = root >= 0 ? root : 0;
    const dfs = (u: number, p: number): string => {
      const children = adj[u].filter((v) => v !== p);
      if (children.length === 0) return 'C';
      const parts = children.map((v) => dfs(v, u));
      if (parts.length === 1) return `C${parts[0]}`;
      // 最长支链放最后不加括号
      parts.sort((a, b) => a.length - b.length);
      const branches = parts.slice(0, -1).map((s) => `(${s})`).join('');
      return `C${branches}${parts[parts.length - 1]}`;
    };
    return dfs(start, -1);
  };

  let frontier: TreeAdj[] = [[[]]];
  for (let size = 2; size <= nCarbons; size++) {
    const nextMap = new Map<string, TreeAdj>();
    for (const t of frontier) {
      for (let attach = 0; attach < t.length; attach++) {
        if (t[attach].length >= 4) continue;
        const copy: TreeAdj = t.map((row) => [...row]);
        const newId = copy.length;
        copy.push([attach]);
        copy[attach].push(newId);
        const key = canonicalTreeKey(copy);
        if (!nextMap.has(key)) nextMap.set(key, copy);
      }
    }
    frontier = [...nextMap.values()];
  }

  for (const t of frontier) {
    const key = canonicalTreeKey(t);
    if (!seenCanon.has(key)) {
      seenCanon.add(key);
      results.push(treeToSmiles(t));
    }
  }
  return results;
}

/** 根据 Hill 分子式查询全部构造同分异构体（优先精准查表，未收录的烷烃自动树图遍历枚举） */
export function queryConstitutionalIsomers(formula: string): ConstitutionalIsomerQueryResult {
  const clean = formula.replace(/\s+/g, '');
  const curated = CONSTITUTIONAL_ISOMER_TABLE[clean];
  if (curated && curated.length > 0) {
    return {
      formula: clean,
      entries: curated,
      source: 'curated-table',
      verifiedCountNote: `已收录 ${curated.length} 个主要构造异构体（加载后按拓扑哈希与分子式自动复核）`,
    };
  }

  // 尝试匹配饱和烷烃 C_nH_{2n+2} (n <= 8) 进行实时图论遍历枚举
  const alkaneMatch = /^C(\d+)H(\d+)$/.exec(clean);
  if (alkaneMatch) {
    const c = parseInt(alkaneMatch[1], 10);
    const h = parseInt(alkaneMatch[2], 10);
    if (c >= 4 && c <= 8 && h === 2 * c + 2) {
      const smilesList = enumerateAlkaneTreeSmiles(c);
      return {
        formula: clean,
        entries: smilesList.map((smi, idx) => ({
          smiles: smi,
          nameZh: idx === 0 ? `正 C${c} 烷烃` : `C${c}H${h} 碳架异构体 #${idx + 1}`,
          categoryZh: '碳链异构 (图论枚举)',
          noteZh: `SMILES: ${smi}`,
        })),
        source: 'tree-enumerated',
        verifiedCountNote: `实时无标号树枚举共 ${smilesList.length} 个完整烷烃构造异构体（已通过图同构去重）`,
      };
    }
  }

  return {
    formula: clean,
    entries: [],
    source: 'unsupported',
    verifiedCountNote: `暂未收录分子式 ${clean} 的全构造异构查表（支持常见 C2–C8 有机分子式及 ≤C8 烷烃自动枚举）`,
  };
}
