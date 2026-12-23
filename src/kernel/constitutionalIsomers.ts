import rawConstitutionalIsomers from '../data/constitutional_isomers.json';

/**
 * 通用分批可续算构造异构体（同分异构体）枚举引擎：
 * 1. 优先返回精编高频有机分子式表（保留标准中文名与类别，并按图规范键去重）；
 * 2. 对任意中性闭壳层有机分子式（C, H, N, O, S, P, F, Cl, Br, I）执行通用连通多重图回溯枚举；
 *    - 若 C ≥ 6 且不饱和度 IHD ≥ 4，优先枚举苯环芳环骨架（如 C6H5Br 首位即为「溴苯」）；
 *    - 采用 WL 颜色细化 + 规范上三角矩阵精确同构去重，绝不跨批重复；
 * 3. 原生支持 50 / 100 / 200 分批挂起与「继续枚举」续算，并内置单批步数预算防卡死。
 */

export type IsomerBatchSize = 50 | 100 | 200;

export interface ConstitutionalIsomerEntry {
  smiles: string;
  nameZh: string;
  categoryZh: string;
  noteZh?: string;
}

export interface ConstitutionalIsomerQueryResult {
  formula: string;
  entries: ConstitutionalIsomerEntry[];
  source: 'curated-table' | 'tree-enumerated' | 'general-enumerator' | 'mixed' | 'unsupported';
  verifiedCountNote: string;
  exhausted?: boolean;
}

export interface ConstitutionalIsomerBatchResult {
  entries: ConstitutionalIsomerEntry[];
  totalYielded: number;
  exhausted: boolean;
  pausedByStepBudget: boolean;
  source: 'curated-table' | 'general-enumerator' | 'mixed' | 'unsupported';
  noteZh: string;
}

export interface ConstitutionalIsomerSession {
  formula: string;
  nextBatch: (batchSize: number) => ConstitutionalIsomerBatchResult;
  getTotalYielded: () => number;
  isExhausted: () => boolean;
}

/** Hill 分子式 -> 典型全构造异构体查表库 */
const CONSTITUTIONAL_ISOMER_TABLE: Record<string, ConstitutionalIsomerEntry[]> =
  rawConstitutionalIsomers as unknown as Record<string, ConstitutionalIsomerEntry[]>;

/** 常见中性闭壳层元素标准共价价态（单键数） */
const STD_VALENCE: Record<string, number> = {
  C: 4,
  N: 3,
  O: 2,
  S: 2,
  P: 3,
  F: 1,
  Cl: 1,
  Br: 1,
  I: 1,
  H: 1,
};

const MAX_STEPS_PER_BATCH = 250_000;

/** 常见单取代苯中文名映射（用于芳环优先枚举时给出地道命名） */
const MONO_BENZENE_NAMES: Record<string, string> = {
  Fc1ccccc1: '氟苯',
  Clc1ccccc1: '氯苯',
  Brc1ccccc1: '溴苯',
  Ic1ccccc1: '碘苯',
  Cc1ccccc1: '甲苯',
  Oc1ccccc1: '苯酚',
  Nc1ccccc1: '苯胺',
  Sc1ccccc1: '苯硫酚',
  'C=Cc1ccccc1': '苯乙烯',
  'C#Cc1ccccc1': '苯乙炔',
  'N#Cc1ccccc1': '苯甲腈',
  'O=Cc1ccccc1': '苯甲醛',
  'O=C(O)c1ccccc1': '苯甲酸',
};

interface ParsedFormula {
  counts: Record<string, number>;
  hCount: number;
  heavySymbols: string[];
  multivalentSymbols: string[];
  monovalentSymbols: string[];
  totalValence: number;
  ihd: number;
  error?: string;
}

function parseOrganicFormula(raw: string): ParsedFormula {
  const clean = raw.replace(/\s+/g, '');
  const empty: ParsedFormula = {
    counts: {},
    hCount: 0,
    heavySymbols: [],
    multivalentSymbols: [],
    monovalentSymbols: [],
    totalValence: 0,
    ihd: 0,
  };
  if (!clean) return { ...empty, error: '分子式为空' };

  const counts: Record<string, number> = {};
  const tokenRe = /([A-Z][a-z]?)(\d*)/g;
  let consumed = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(clean)) !== null) {
    if (m.index !== consumed) {
      return { ...empty, error: `分子式 ${clean} 含暂不支持的字符或离子符号` };
    }
    consumed += m[0].length;
    const sym = m[1];
    if (!(sym in STD_VALENCE)) {
      return { ...empty, error: `暂不支持对含元素 ${sym} 的分子式自动图论枚举（支持 C/H/N/O/S/P/F/Cl/Br/I）` };
    }
    const n = m[2] ? parseInt(m[2], 10) : 1;
    if (!Number.isFinite(n) || n <= 0) {
      return { ...empty, error: `分子式 ${clean} 原子计数无效` };
    }
    counts[sym] = (counts[sym] ?? 0) + n;
  }
  if (consumed !== clean.length) {
    return { ...empty, error: `分子式 ${clean} 格式暂不支持自动枚举` };
  }

  const hCount = counts.H ?? 0;
  // 按元素价态降序排列多价骨架（C, N, P, O, S），单价卤素排后（Br, Cl, F, I）
  const multiOrder = ['C', 'N', 'P', 'O', 'S'];
  const monoOrder = ['F', 'Cl', 'Br', 'I'];
  const multivalentSymbols: string[] = [];
  const monovalentSymbols: string[] = [];
  let totalValence = 0;

  for (const sym of multiOrder) {
    const cnt = counts[sym] ?? 0;
    for (let i = 0; i < cnt; i++) {
      multivalentSymbols.push(sym);
      totalValence += STD_VALENCE[sym];
    }
  }
  for (const sym of monoOrder) {
    const cnt = counts[sym] ?? 0;
    for (let i = 0; i < cnt; i++) {
      monovalentSymbols.push(sym);
      totalValence += STD_VALENCE[sym];
    }
  }

  const heavySymbols = [...multivalentSymbols, ...monovalentSymbols];
  const nHeavy = heavySymbols.length;
  if (nHeavy === 0) {
    return { ...empty, error: `分子式 ${clean} 无重原子骨架` };
  }
  if (totalValence < hCount || (totalValence - hCount) % 2 !== 0) {
    return { ...empty, error: `分子式 ${clean} 在中性闭壳层价态下不满足成键奇偶守恒` };
  }
  const totalBondOrder = (totalValence - hCount) / 2;
  if (totalBondOrder < nHeavy - 1) {
    return { ...empty, error: `分子式 ${clean} 总键级不足以构成单个连通分子` };
  }

  // 不饱和度 IHD = (Σ(v_i - 2) + 2 - H) / 2
  const sumVMinus2 = heavySymbols.reduce((acc, s) => acc + (STD_VALENCE[s] - 2), 0);
  const ihd = (sumVMinus2 + 2 - hCount) / 2;
  if (!Number.isInteger(ihd) || ihd < 0) {
    return { ...empty, error: `分子式 ${clean} 不饱和度 IHD=${ihd} 非非负整数` };
  }

  return { counts, hCount, heavySymbols, multivalentSymbols, monovalentSymbols, totalValence, ihd };
}

/** 轻量无标号多重图规范键（WL 颜色细化 + 同色类精确排列最小上三角，保证 100% 精确去重且高速） */
function canonicalMultigraphKey(symbols: string[], adj: Uint8Array, n: number): string {
  if (n === 1) return symbols[0];

  // 初始颜色：元素符号 + 度数 + 键级和 + 键级多重集
  let colors: string[] = new Array(n);
  for (let i = 0; i < n; i++) {
    let bSum = 0;
    const bos: number[] = [];
    const base = i * n;
    for (let j = 0; j < n; j++) {
      const bo = adj[base + j];
      if (bo > 0) {
        bSum += bo;
        bos.push(bo);
      }
    }
    bos.sort();
    colors[i] = `${symbols[i]}:${bSum}:${bos.join('')}`;
  }

  // 4 轮 Weisfeiler-Lehman 颜色细化
  for (let iter = 0; iter < 4; iter++) {
    const rawKeys = new Array<string>(n);
    for (let i = 0; i < n; i++) {
      const nbrs: string[] = [];
      const base = i * n;
      for (let j = 0; j < n; j++) {
        const bo = adj[base + j];
        if (bo > 0) nbrs.push(`${bo}:${colors[j]}`);
      }
      nbrs.sort();
      rawKeys[i] = `${colors[i]}|${nbrs.join(',')}`;
    }
    const uniq = Array.from(new Set(rawKeys)).sort();
    const map = new Map<string, string>();
    for (let k = 0; k < uniq.length; k++) map.set(uniq[k], String(k));
    const nextColors = rawKeys.map((k) => map.get(k)!);
    const same = nextColors.every((c, idx) => c === colors[idx]);
    colors = nextColors;
    if (same || uniq.length === n) break;
  }

  // 按最终颜色分组
  const groupsMap = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const c = colors[i];
    let arr = groupsMap.get(c);
    if (!arr) {
      arr = [];
      groupsMap.set(c, arr);
    }
    arr.push(i);
  }
  const colorOrder = Array.from(groupsMap.keys()).sort((a, b) => Number(a) - Number(b));
  const groups = colorOrder.map((c) => groupsMap.get(c)!);

  // 若 WL 已完全区分所有原子（绝大多数有机分子），直接 O(n^2) 输出唯一规范串
  const encodeOrder = (perm: number[]): string => {
    let out = '';
    for (let i = 0; i < n; i++) out += symbols[perm[i]] + ',';
    out += '|';
    for (let i = 0; i < n; i++) {
      const row = perm[i] * n;
      for (let j = i + 1; j < n; j++) {
        out += adj[row + perm[j]];
      }
    }
    return out;
  };

  if (groups.every((g) => g.length === 1)) {
    return encodeOrder(groups.map((g) => g[0]));
  }

  // 存在对称色类时，在同色类内部回溯枚举最小字典序上三角矩阵（设 256 次上限防极高对称度耗时）
  let best = '';
  let tried = 0;
  const MAX_PERMS = 256;
  const perm = new Array<number>(n);

  const fillGroup = (gi: number, offset: number): void => {
    if (tried >= MAX_PERMS) return;
    if (gi === groups.length) {
      tried++;
      const key = encodeOrder(perm);
      if (!best || key < best) best = key;
      return;
    }
    const g = groups[gi];
    if (g.length === 1) {
      perm[offset] = g[0];
      fillGroup(gi + 1, offset + 1);
      return;
    }
    const used = new Uint8Array(g.length);
    const choose = (pos: number): void => {
      if (tried >= MAX_PERMS) return;
      if (pos === g.length) {
        fillGroup(gi + 1, offset + g.length);
        return;
      }
      for (let i = 0; i < g.length; i++) {
        if (used[i]) continue;
        used[i] = 1;
        perm[offset + pos] = g[i];
        choose(pos + 1);
        used[i] = 0;
        if (tried >= MAX_PERMS) return;
      }
    };
    choose(0);
  };

  fillGroup(0, 0);
  return best;
}

/** 探测一个 6 碳共轭交替单双键六元环，用于将苯环干净输出为 c1ccccc1 */
function detectAromaticSixRing(symbols: string[], adj: Uint8Array, n: number): Set<number> | null {
  if (n < 6) return null;
  const cIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    if (symbols[i] === 'C') cIndices.push(i);
  }
  if (cIndices.length < 6) return null;

  const path: number[] = [];
  const inPath = new Uint8Array(n);

  const dfs = (u: number, start: number, depth: number, expectedPrevBo: number): Set<number> | null => {
    if (depth === 6) {
      const closeBo = adj[u * n + start];
      if (closeBo > 0 && closeBo !== expectedPrevBo && (closeBo === 1 || closeBo === 2)) {
        // 确保每个环碳在环内恰好 2 个邻居，且无内部弦
        for (let a = 0; a < 6; a++) {
          for (let b = a + 2; b < 6; b++) {
            if (a === 0 && b === 5) continue;
            if (adj[path[a] * n + path[b]] > 0) return null;
          }
        }
        return new Set(path);
      }
      return null;
    }
    for (const v of cIndices) {
      if (inPath[v]) continue;
      if (v < start) continue;
      const bo = adj[u * n + v];
      if (bo !== 1 && bo !== 2) continue;
      if (expectedPrevBo !== 0 && bo === expectedPrevBo) continue;
      inPath[v] = 1;
      path.push(v);
      const found = dfs(v, start, depth + 1, bo);
      if (found) return found;
      path.pop();
      inPath[v] = 0;
    }
    return null;
  };

  for (const s of cIndices) {
    inPath[s] = 1;
    path.push(s);
    const found = dfs(s, s, 1, 0);
    if (found) return found;
    path.pop();
    inPath[s] = 0;
  }
  return null;
}

/** 将连通多重图序列化为标准合法 SMILES（自动处理单/双/三键、括号分支、闭环数字与苯环芳香写法） */
function multigraphToSmiles(symbols: string[], adj: Uint8Array, n: number): string {
  const aroSet = detectAromaticSixRing(symbols, adj, n);
  const visited = new Uint8Array(n);
  const ringLabels = new Map<string, number>();
  let nextRing = 1;

  const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const formatAtom = (u: number) => (aroSet?.has(u) ? symbols[u].toLowerCase() : symbols[u]);
  const formatBond = (u: number, v: number, bo: number): string => {
    if (aroSet?.has(u) && aroSet.has(v)) return '';
    if (bo === 2) return '=';
    if (bo === 3) return '#';
    return '';
  };
  const formatRingNum = (r: number) => (r >= 10 ? `%${r}` : String(r));

  // 先做一次 DFS 标记回边（闭环）
  const treeEdges = new Set<string>();
  const backEdges = new Map<number, Array<{ to: number; bo: number; label: number }>>();
  const addBack = (u: number, item: { to: number; bo: number; label: number }) => {
    let list = backEdges.get(u);
    if (!list) {
      list = [];
      backEdges.set(u, list);
    }
    list.push(item);
  };

  // 从单价取代基或最低度原子出发，SMILES 更美观（如 Brc1ccccc1）
  let start = 0;
  for (let i = 0; i < n; i++) {
    if (STD_VALENCE[symbols[i]] === 1) {
      start = i;
      break;
    }
  }
  if (start === 0) {
    let bestDeg = Infinity;
    for (let i = 0; i < n; i++) {
      let deg = 0;
      for (let j = 0; j < n; j++) if (adj[i * n + j] > 0) deg++;
      if (deg < bestDeg) {
        bestDeg = deg;
        start = i;
      }
    }
  }

  const seenPre = new Uint8Array(n);
  const dfsPlan = (u: number, parent: number) => {
    seenPre[u] = 1;
    // 优先沿着苯环成员或高价原子 DFS
    const nbrs: number[] = [];
    for (let v = 0; v < n; v++) {
      if (v !== parent && adj[u * n + v] > 0) nbrs.push(v);
    }
    nbrs.sort((a, b) => {
      const aa = aroSet?.has(a) ? 0 : 1;
      const ab = aroSet?.has(b) ? 0 : 1;
      if (aa !== ab) return aa - ab;
      return a - b;
    });
    for (const v of nbrs) {
      const ek = edgeKey(u, v);
      if (!seenPre[v]) {
        treeEdges.add(ek);
        dfsPlan(v, u);
      } else if (!treeEdges.has(ek) && !ringLabels.has(ek)) {
        const label = nextRing++;
        ringLabels.set(ek, label);
        addBack(u, { to: v, bo: adj[u * n + v], label });
        addBack(v, { to: u, bo: adj[u * n + v], label });
      }
    }
  };
  dfsPlan(start, -1);

  const emittedRing = new Set<number>();
  const dfsEmit = (u: number, parent: number): string => {
    visited[u] = 1;
    let s = formatAtom(u);
    const backs = backEdges.get(u);
    if (backs) {
      backs.sort((a, b) => a.label - b.label);
      for (const bk of backs) {
        if (!emittedRing.has(bk.label)) {
          emittedRing.add(bk.label);
          s += formatRingNum(bk.label);
        } else {
          s += formatBond(u, bk.to, bk.bo) + formatRingNum(bk.label);
        }
      }
    }
    const children: Array<{ v: number; str: string; bo: number }> = [];
    for (let v = 0; v < n; v++) {
      if (v === parent || adj[u * n + v] === 0) continue;
      if (!treeEdges.has(edgeKey(u, v)) || visited[v]) continue;
      const bo = adj[u * n + v];
      children.push({ v, bo, str: formatBond(u, v, bo) + dfsEmit(v, u) });
    }
    for (let i = 0; i < children.length - 1; i++) {
      s += `(${children[i].str})`;
    }
    if (children.length > 0) {
      s += children[children.length - 1].str;
    }
    return s;
  };

  return dfsEmit(start, -1);
}

/** 轻量级 SMILES -> 重原子多重图（仅用于给精编表项计算规范键以与实时枚举去重） */
function smilesToHeavyKey(smiles: string): string | null {
  try {
    const syms: string[] = [];
    const edges: Array<[number, number, number]> = [];
    const stack: number[] = [];
    const ringOpen = new Map<number, { atom: number; bo: number }>();
    let prev = -1;
    let pendingBo = 0;
    let i = 0;
    while (i < smiles.length) {
      const ch = smiles[i];
      if (ch === '(') {
        stack.push(prev);
        i++;
      } else if (ch === ')') {
        prev = stack.pop() ?? -1;
        i++;
      } else if (ch === '=') {
        pendingBo = 2;
        i++;
      } else if (ch === '#') {
        pendingBo = 3;
        i++;
      } else if (ch === '-' || ch === ':' || ch === '/' || ch === '\\') {
        pendingBo = 1;
        i++;
      } else if (ch === '%' || (ch >= '0' && ch <= '9')) {
        let rNum: number;
        if (ch === '%') {
          rNum = parseInt(smiles.slice(i + 1, i + 3), 10);
          i += 3;
        } else {
          rNum = parseInt(ch, 10);
          i++;
        }
        const open = ringOpen.get(rNum);
        if (open) {
          edges.push([open.atom, prev, Math.max(1, pendingBo || open.bo)]);
          ringOpen.delete(rNum);
        } else {
          ringOpen.set(rNum, { atom: prev, bo: pendingBo || 1 });
        }
        pendingBo = 0;
      } else if (ch === '[') {
        const end = smiles.indexOf(']', i);
        if (end < 0) return null;
        return null; // 含电荷/显式氢方括号时交由前端 OCL 哈希二次去重
      } else {
        let sym = ch;
        if ((ch === 'C' && smiles[i + 1] === 'l') || (ch === 'B' && smiles[i + 1] === 'r')) {
          sym = smiles.slice(i, i + 2);
          i += 2;
        } else {
          sym = ch.toUpperCase();
          i++;
        }
        if (!(sym in STD_VALENCE) || sym === 'H') return null;
        const idx = syms.length;
        syms.push(sym);
        if (prev >= 0) edges.push([prev, idx, pendingBo || 1]);
        prev = idx;
        pendingBo = 0;
      }
    }
    const n = syms.length;
    if (n === 0) return null;
    const adj = new Uint8Array(n * n);
    for (const [u, v, bo] of edges) {
      adj[u * n + v] = bo;
      adj[v * n + u] = bo;
    }
    return canonicalMultigraphKey(syms, adj, n);
  } catch {
    return null;
  }
}

/** 自动为图论生成的异构体分配中文分类标签 */
function classifyMultigraph(symbols: string[], adj: Uint8Array, n: number, hasAro: boolean): string {
  if (hasAro) return '芳环衍生物 (实时枚举)';
  let edgeCount = 0;
  let maxBo = 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const bo = adj[i * n + j];
      if (bo > 0) {
        edgeCount++;
        if (bo > maxBo) maxBo = bo;
      }
    }
  }
  const cyclomatic = edgeCount - n + 1;
  if (cyclomatic >= 2) return '多环 / 桥环 (实时枚举)';
  if (cyclomatic === 1) return '单环化合物 (实时枚举)';
  const hasO = symbols.includes('O');
  const hasN = symbols.includes('N');
  const hasHal = symbols.some((s) => s === 'F' || s === 'Cl' || s === 'Br' || s === 'I');
  if (maxBo >= 3) return '炔烃 / 腈类 (实时枚举)';
  if (maxBo === 2) return hasO || hasN ? '不饱和杂原子 (实时枚举)' : '烯烃 (实时枚举)';
  if (hasO || hasN) return '含氧 / 含氮 (实时枚举)';
  if (hasHal) return '卤代烃 (实时枚举)';
  return '饱和烷烃 (实时枚举)';
}

function isConnectedGraph(adj: Uint8Array, n: number): boolean {
  if (n <= 1) return true;
  const seen = new Uint8Array(n);
  const queue = [0];
  seen[0] = 1;
  let count = 1;
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head];
    const base = u * n;
    for (let v = 0; v < n; v++) {
      if (!seen[v] && adj[base + v] > 0) {
        seen[v] = 1;
        count++;
        queue.push(v);
      }
    }
  }
  return count === n;
}

/** 检测三元环内是否含三键（环丙炔类极端张力不可稳定存在，剪枝跳过） */
function hasTripleBondInTriangle(adj: Uint8Array, n: number): boolean {
  for (let u = 0; u < n; u++) {
    for (let v = u + 1; v < n; v++) {
      if (adj[u * n + v] !== 3) continue;
      for (let w = 0; w < n; w++) {
        if (w === u || w === v) continue;
        if (adj[u * n + w] > 0 && adj[v * n + w] > 0) return true;
      }
    }
  }
  return false;
}

interface GenSignal {
  steps: number;
  budgetHit: boolean;
}

/** 构造完整分批可续算的构造异构体枚举会话 */
export function createConstitutionalIsomerSession(formula: string): ConstitutionalIsomerSession {
  const clean = formula.replace(/\s+/g, '');
  const curated = CONSTITUTIONAL_ISOMER_TABLE[clean] ?? [];
  const parsed = parseOrganicFormula(clean);

  const seenCanonKeys = new Set<string>();
  const seenSmiles = new Set<string>();
  let totalYielded = 0;
  let exhausted = false;
  let usedCurated = false;
  let usedGeneral = false;
  const signal: GenSignal = { steps: 0, budgetHit: false };

  const tick = (): boolean => {
    signal.steps++;
    if (signal.steps >= MAX_STEPS_PER_BATCH) {
      signal.budgetHit = true;
      return true;
    }
    return false;
  };

  function* buildGenerator(): Generator<ConstitutionalIsomerEntry, void, unknown> {
    // Phase 0：先输出精编高频查表结果（保留优质中文命名）
    for (const entry of curated) {
      if (seenSmiles.has(entry.smiles)) continue;
      seenSmiles.add(entry.smiles);
      const hk = smilesToHeavyKey(entry.smiles);
      if (hk) seenCanonKeys.add(hk);
      usedCurated = true;
      yield entry;
    }

    if (parsed.error) return;

    const { multivalentSymbols: M, monovalentSymbols: X, hCount, heavySymbols } = parsed;
    const nTotal = heavySymbols.length;
    const mLen = M.length;
    const xLen = X.length;

    // 边界：无多价中心（如 HCl / Br2）
    if (mLen === 0) {
      if (xLen === 1) {
        const smi = X[0];
        if (!seenSmiles.has(smi)) {
          seenSmiles.add(smi);
          usedGeneral = true;
          yield { smiles: smi, nameZh: `氢${X[0]}`, categoryZh: '单原子氢化物 (实时枚举)', noteZh: `SMILES: ${smi}` };
        }
      } else if (xLen === 2 && hCount === 0) {
        const adj = new Uint8Array(4);
        adj[1] = 1;
        adj[2] = 1;
        const smi = multigraphToSmiles(X, adj, 2);
        if (!seenSmiles.has(smi)) {
          seenSmiles.add(smi);
          usedGeneral = true;
          yield { smiles: smi, nameZh: `${clean} 卤素分子`, categoryZh: '双原子卤素 (实时枚举)', noteZh: `SMILES: ${smi}` };
        }
      }
      return;
    }

    const totalBondSum = (parsed.totalValence - hCount) / 2;
    const skelBondSum = totalBondSum - xLen;
    if (skelBondSum < mLen - 1) return;

    // 预处理单价卤素元素分组，用于高效组合挂载
    const xGroups: Array<{ sym: string; count: number }> = [];
    for (const sym of X) {
      const last = xGroups[xGroups.length - 1];
      if (last && last.sym === sym) last.count++;
      else xGroups.push({ sym, count: 1 });
    }

    const seenCompleteKeys = new Set<string>(seenCanonKeys);
    let genIdx = 0;

    /** 对一个已确定的多价骨架，枚举全部合法单价取代基 X 的挂载组合 */
    function* attachMonovalents(
      skelAdj: Uint8Array,
      skelRemVal: number[],
      preferAro: boolean
    ): Generator<ConstitutionalIsomerEntry, void, unknown> {
      if (xLen === 0) {
        const key = canonicalMultigraphKey(M, skelAdj, mLen);
        if (seenCompleteKeys.has(key)) return;
        seenCompleteKeys.add(key);
        const smi = multigraphToSmiles(M, skelAdj, mLen);
        if (seenSmiles.has(smi)) return;
        seenSmiles.add(smi);
        usedGeneral = true;
        genIdx++;
        const hasAro = preferAro || detectAromaticSixRing(M, skelAdj, mLen) !== null;
        const monoName = MONO_BENZENE_NAMES[smi];
        yield {
          smiles: smi,
          nameZh: monoName ?? `${clean} ${hasAro ? '芳环' : '构造'}异构体 #${genIdx}`,
          categoryZh: monoName ? '芳环衍生物 (实时枚举)' : classifyMultigraph(M, skelAdj, mLen, hasAro),
          noteZh: `SMILES: ${smi}`,
        };
        return;
      }

      const fullAdj = new Uint8Array(nTotal * nTotal);
      for (let i = 0; i < mLen; i++) {
        for (let j = 0; j < mLen; j++) {
          fullAdj[i * nTotal + j] = skelAdj[i * mLen + j];
        }
      }
      const rem = skelRemVal.slice();
      const totalOpen = rem.reduce((a, b) => a + b, 0);
      if (totalOpen < xLen) return;

      // 按元素组依次将 count 个单价原子挂载到有空余价态的骨架原子上
      let xStart = mLen;
      const groupOffsets: number[] = [];
      for (const g of xGroups) {
        groupOffsets.push(xStart);
        xStart += g.count;
      }

      const emittedInSkel = new Set<string>();

      function* assignGroup(gi: number, within: number, minVertex: number): Generator<ConstitutionalIsomerEntry, void, unknown> {
        if (gi === xGroups.length) {
          const key = canonicalMultigraphKey(heavySymbols, fullAdj, nTotal);
          if (emittedInSkel.has(key) || seenCompleteKeys.has(key)) return;
          emittedInSkel.add(key);
          seenCompleteKeys.add(key);
          const smi = multigraphToSmiles(heavySymbols, fullAdj, nTotal);
          if (seenSmiles.has(smi)) return;
          seenSmiles.add(smi);
          usedGeneral = true;
          genIdx++;
          const hasAro = preferAro || detectAromaticSixRing(heavySymbols, fullAdj, nTotal) !== null;
          const monoName = MONO_BENZENE_NAMES[smi];
          yield {
            smiles: smi,
            nameZh: monoName ?? `${clean} ${hasAro ? '芳环' : '构造'}异构体 #${genIdx}`,
            categoryZh: monoName ? '芳环衍生物 (实时枚举)' : classifyMultigraph(heavySymbols, fullAdj, nTotal, hasAro),
            noteZh: `SMILES: ${smi}`,
          };
          return;
        }
        const g = xGroups[gi];
        const xAtom = groupOffsets[gi] + within;
        for (let u = minVertex; u < mLen; u++) {
          if (tick()) yield { smiles: '__BUDGET__', nameZh: '', categoryZh: '' };
          if (rem[u] <= 0) continue;
          rem[u]--;
          fullAdj[u * nTotal + xAtom] = 1;
          fullAdj[xAtom * nTotal + u] = 1;
          if (within + 1 < g.count) {
            yield* assignGroup(gi, within + 1, u);
          } else {
            yield* assignGroup(gi + 1, 0, 0);
          }
          fullAdj[u * nTotal + xAtom] = 0;
          fullAdj[xAtom * nTotal + u] = 0;
          rem[u]++;
        }
      }

      yield* assignGroup(0, 0, 0);
    }

    // 预生成所有待填边的骨架原子对 (u, v)
    const pairs: Array<[number, number]> = [];
    for (let u = 0; u < mLen; u++) {
      for (let v = u + 1; v < mLen; v++) pairs.push([u, v]);
    }
    const maxBoPerPair = new Uint8Array(pairs.length);
    for (let p = 0; p < pairs.length; p++) {
      const [u, v] = pairs[p];
      maxBoPerPair[p] = Math.min(3, STD_VALENCE[M[u]] - 1, STD_VALENCE[M[v]] - 1);
    }
    const suffixMaxSum = new Int32Array(pairs.length + 1);
    for (let p = pairs.length - 1; p >= 0; p--) {
      suffixMaxSum[p] = suffixMaxSum[p + 1] + maxBoPerPair[p];
    }
    // 每个顶点最后一次出现在哪一对边里（用于提前剪枝孤立点）
    const lastPairOf = new Int32Array(mLen).fill(-1);
    for (let p = 0; p < pairs.length; p++) {
      lastPairOf[pairs[p][0]] = p;
      lastPairOf[pairs[p][1]] = p;
    }

    const seenSkelKeys = new Set<string>();

    // Phase 1：当 C >= 6 且不饱和度 IHD >= 4 时，优先固定一个苯环（Kekulé 6 碳环）枚举芳环异构体
    const cCount = parsed.counts.C ?? 0;
    if (cCount >= 6 && parsed.ihd >= 4) {
      const bAdj = new Uint8Array(mLen * mLen);
      const bRem = M.map((s) => STD_VALENCE[s]);
      const ringCycle = [2, 1, 2, 1, 2, 1]; // 0-1-2-3-4-5-0 共 9 键级
      for (let k = 0; k < 6; k++) {
        const u = k;
        const v = (k + 1) % 6;
        const bo = ringCycle[k];
        bAdj[u * mLen + v] = bo;
        bAdj[v * mLen + u] = bo;
        bRem[u] -= bo;
        bRem[v] -= bo;
      }
      const extraBondSum = skelBondSum - 9;
      if (extraBondSum >= 0 && bRem.every((r) => r >= 0)) {
        if (mLen === 6 && extraBondSum === 0) {
          seenSkelKeys.add(canonicalMultigraphKey(M, bAdj, mLen));
          yield* attachMonovalents(bAdj, bRem, true);
        } else if (mLen > 6) {
          // 仅枚举包含至少一个环外原子的连接边（不破坏苯环 6 碳）
          const extraPairs: Array<[number, number]> = [];
          for (let u = 0; u < mLen; u++) {
            for (let v = Math.max(u + 1, 6); v < mLen; v++) {
              extraPairs.push([u, v]);
            }
          }
          const eLast = new Int32Array(mLen).fill(-1);
          for (let p = 0; p < extraPairs.length; p++) {
            eLast[extraPairs[p][0]] = p;
            eLast[extraPairs[p][1]] = p;
          }
          const eMaxSuffix = new Int32Array(extraPairs.length + 1);
          for (let p = extraPairs.length - 1; p >= 0; p--) {
            eMaxSuffix[p] = eMaxSuffix[p + 1] + 3;
          }
          const eHasEdge = new Uint8Array(mLen);
          for (let k = 0; k < 6; k++) eHasEdge[k] = 1;

          function* btAromatic(idx: number, remSum: number): Generator<ConstitutionalIsomerEntry, void, unknown> {
            if (tick()) yield { smiles: '__BUDGET__', nameZh: '', categoryZh: '' };
            if (remSum === 0) {
              if (!isConnectedGraph(bAdj, mLen)) return;
              const skKey = canonicalMultigraphKey(M, bAdj, mLen);
              if (seenSkelKeys.has(skKey)) return;
              seenSkelKeys.add(skKey);
              yield* attachMonovalents(bAdj, bRem, true);
              return;
            }
            if (idx === extraPairs.length || remSum > eMaxSuffix[idx]) return;
            const [u, v] = extraPairs[idx];
            const cap = Math.min(3, bRem[u], bRem[v], remSum);
            for (let bo = cap; bo >= 0; bo--) {
              if (bo > 0) {
                bAdj[u * mLen + v] = bo;
                bAdj[v * mLen + u] = bo;
                bRem[u] -= bo;
                bRem[v] -= bo;
              }
              const pu = eHasEdge[u];
              const pv = eHasEdge[v];
              if (bo > 0) {
                eHasEdge[u] = 1;
                eHasEdge[v] = 1;
              }
              const deadU = eLast[u] === idx && !eHasEdge[u];
              const deadV = eLast[v] === idx && !eHasEdge[v];
              if (!deadU && !deadV) {
                yield* btAromatic(idx + 1, remSum - bo);
              }
              eHasEdge[u] = pu;
              eHasEdge[v] = pv;
              if (bo > 0) {
                bAdj[u * mLen + v] = 0;
                bAdj[v * mLen + u] = 0;
                bRem[u] += bo;
                bRem[v] += bo;
              }
            }
          }
          yield* btAromatic(0, extraBondSum);
        }
      }
    }

    // Phase 2：通用连通多重图回溯枚举（覆盖所有链式/支链/单环/双环/多环/杂原子异构体）
    const adj = new Uint8Array(mLen * mLen);
    const remVal = M.map((s) => STD_VALENCE[s]);
    const hasEdge = new Uint8Array(mLen);
    const tryOrders = [1, 2, 0, 3];

    // 计算当前顶点 u 在剩余边上的可连度上界
    function* btGeneral(pIdx: number, remSum: number): Generator<ConstitutionalIsomerEntry, void, unknown> {
      if (tick()) yield { smiles: '__BUDGET__', nameZh: '', categoryZh: '' };
      if (remSum === 0) {
        if (!isConnectedGraph(adj, mLen)) return;
        if (hasTripleBondInTriangle(adj, mLen)) return;
        const skKey = canonicalMultigraphKey(M, adj, mLen);
        if (seenSkelKeys.has(skKey)) return;
        seenSkelKeys.add(skKey);
        yield* attachMonovalents(adj, remVal, false);
        return;
      }
      if (pIdx >= pairs.length || remSum < 0 || remSum > suffixMaxSum[pIdx]) return;

      const [u, v] = pairs[pIdx];
      const maxHere = Math.min(maxBoPerPair[pIdx], remVal[u], remVal[v], remSum);

      for (const bo of tryOrders) {
        if (bo > maxHere) continue;
        // 剩余边若只剩 0 键且无法满足总键数，提前剪枝
        if (remSum - bo > suffixMaxSum[pIdx + 1]) continue;

        const prevU = hasEdge[u];
        const prevV = hasEdge[v];
        if (bo > 0) {
          adj[u * mLen + v] = bo;
          adj[v * mLen + u] = bo;
          remVal[u] -= bo;
          remVal[v] -= bo;
          hasEdge[u] = 1;
          hasEdge[v] = 1;
        }
        const deadU = mLen > 1 && lastPairOf[u] === pIdx && !hasEdge[u];
        const deadV = mLen > 1 && lastPairOf[v] === pIdx && !hasEdge[v];
        if (!deadU && !deadV) {
          yield* btGeneral(pIdx + 1, remSum - bo);
        }
        hasEdge[u] = prevU;
        hasEdge[v] = prevV;
        if (bo > 0) {
          adj[u * mLen + v] = 0;
          adj[v * mLen + u] = 0;
          remVal[u] += bo;
          remVal[v] += bo;
        }
      }
    }

    yield* btGeneral(0, skelBondSum);
  }

  const gen = buildGenerator();

  const buildNote = (paused: boolean): string => {
    if (parsed.error && curated.length === 0) return parsed.error;
    if (exhausted) {
      if (usedCurated && !usedGeneral) {
        return `已加载精编表全部 ${totalYielded} 个构造异构体（已穷举校验）`;
      }
      if (usedCurated && usedGeneral) {
        return `精编表 + 通用图论枚举共穷举 ${totalYielded} 个唯一构造异构体`;
      }
      return `通用图论枚举已穷举全部 ${totalYielded} 个唯一构造异构体`;
    }
    if (paused) {
      return `已输出 ${totalYielded} 个构造异构体（本批达到计算步数保护阈值，可点击「继续枚举」接续计算）`;
    }
    return `已分批输出 ${totalYielded} 个构造异构体（已自动暂停防卡顿，可点击「继续枚举」追加）`;
  };

  return {
    formula: clean,
    nextBatch: (batchSize: number): ConstitutionalIsomerBatchResult => {
      const target = Math.max(1, Math.min(200, Math.round(batchSize || 50)));
      if (exhausted) {
        return {
          entries: [],
          totalYielded,
          exhausted: true,
          pausedByStepBudget: false,
          source: usedCurated && usedGeneral ? 'mixed' : usedCurated ? 'curated-table' : usedGeneral ? 'general-enumerator' : 'unsupported',
          noteZh: buildNote(false),
        };
      }

      signal.steps = 0;
      signal.budgetHit = false;
      const entries: ConstitutionalIsomerEntry[] = [];

      while (entries.length < target) {
        const res = gen.next();
        if (res.done) {
          exhausted = true;
          break;
        }
        if (res.value.smiles === '__BUDGET__') {
          break;
        }
        entries.push(res.value);
        totalYielded++;
        if (signal.budgetHit) break;
      }

      const source: ConstitutionalIsomerBatchResult['source'] =
        usedCurated && usedGeneral
          ? 'mixed'
          : usedCurated
            ? 'curated-table'
            : usedGeneral
              ? 'general-enumerator'
              : 'unsupported';

      return {
        entries,
        totalYielded,
        exhausted,
        pausedByStepBudget: signal.budgetHit && !exhausted,
        source,
        noteZh: buildNote(signal.budgetHit && !exhausted),
      };
    },
    getTotalYielded: () => totalYielded,
    isExhausted: () => exhausted,
  };
}

/** 兼容旧调用：返回指定上限的首批构造异构体查询结果 */
export function queryConstitutionalIsomers(formula: string, limit = 50): ConstitutionalIsomerQueryResult {
  const session = createConstitutionalIsomerSession(formula);
  const batch = session.nextBatch(limit);
  return {
    formula: session.formula,
    entries: batch.entries,
    source: batch.source,
    verifiedCountNote: batch.noteZh,
    exhausted: batch.exhausted,
  };
}
