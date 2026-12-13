/**
 * 生物大分子序列构建引擎（参考 Ketcher Macromolecules / HELM 规范）
 * 1. 肽链构建器：支持全部 20 种天然 L-氨基酸单字母（如 AGFV）或三字母（Ala-Gly-Phe-Val）序列、
 *    N-端乙酰化 (Ac-)、C-端酰胺化 (-NH2)，编译为精确手性原子级 SMILES，并严格计算 MW、等电点 pI、pH 7.4 净电荷。
 * 2. 核酸寡聚体构建器：支持 DNA (A/T/G/C) 与 RNA (A/U/G/C) 5'→3' 磷酸二酯链编译，计算 MW、GC% 与近似 Tm。
 */

export interface AminoAcidSpec {
  code1: string;
  code3: string;
  nameZh: string;
  /** Backbone-to-backbone SMILES fragment from N-terminus to C=O (excluding trailing O) */
  backboneSmiles: string;
  pKaSide: number | null;
  sideType: 'acidic' | 'basic' | 'neutral';
  residueWeight: number;
}

export const AMINO_ACIDS: AminoAcidSpec[] = [
  { code1: 'G', code3: 'Gly', nameZh: '甘氨酸', backboneSmiles: 'NCC(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 57.05 },
  { code1: 'A', code3: 'Ala', nameZh: '丙氨酸', backboneSmiles: 'N[C@@H](C)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 71.08 },
  { code1: 'V', code3: 'Val', nameZh: '缬氨酸', backboneSmiles: 'N[C@@H](C(C)C)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 99.13 },
  { code1: 'L', code3: 'Leu', nameZh: '亮氨酸', backboneSmiles: 'N[C@@H](CC(C)C)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 113.16 },
  { code1: 'I', code3: 'Ile', nameZh: '异亮氨酸', backboneSmiles: 'N[C@@H]([C@@H](C)CC)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 113.16 },
  { code1: 'M', code3: 'Met', nameZh: '蛋氨酸', backboneSmiles: 'N[C@@H](CCSC)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 131.20 },
  { code1: 'F', code3: 'Phe', nameZh: '苯丙氨酸', backboneSmiles: 'N[C@@H](Cc1ccccc1)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 147.18 },
  { code1: 'W', code3: 'Trp', nameZh: '色氨酸', backboneSmiles: 'N[C@@H](Cc1c[nH]c2ccccc12)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 186.21 },
  { code1: 'P', code3: 'Pro', nameZh: '脯氨酸', backboneSmiles: 'N1CCC[C@H]1C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 97.12 },
  { code1: 'S', code3: 'Ser', nameZh: '丝氨酸', backboneSmiles: 'N[C@@H](CO)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 87.08 },
  { code1: 'T', code3: 'Thr', nameZh: '苏氨酸', backboneSmiles: 'N[C@@H]([C@H](O)C)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 101.11 },
  { code1: 'C', code3: 'Cys', nameZh: '半胱氨酸', backboneSmiles: 'N[C@@H](CS)C(=O)', pKaSide: 8.18, sideType: 'acidic', residueWeight: 103.14 },
  { code1: 'Y', code3: 'Tyr', nameZh: '酪氨酸', backboneSmiles: 'N[C@@H](Cc1ccc(O)cc1)C(=O)', pKaSide: 10.07, sideType: 'acidic', residueWeight: 163.18 },
  { code1: 'N', code3: 'Asn', nameZh: '天冬酰胺', backboneSmiles: 'N[C@@H](CC(=O)N)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 114.10 },
  { code1: 'Q', code3: 'Gln', nameZh: '谷氨酰胺', backboneSmiles: 'N[C@@H](CCC(=O)N)C(=O)', pKaSide: null, sideType: 'neutral', residueWeight: 128.13 },
  { code1: 'D', code3: 'Asp', nameZh: '天冬氨酸', backboneSmiles: 'N[C@@H](CC(=O)O)C(=O)', pKaSide: 3.65, sideType: 'acidic', residueWeight: 115.09 },
  { code1: 'E', code3: 'Glu', nameZh: '谷氨酸', backboneSmiles: 'N[C@@H](CCC(=O)O)C(=O)', pKaSide: 4.25, sideType: 'acidic', residueWeight: 129.12 },
  { code1: 'K', code3: 'Lys', nameZh: '赖氨酸', backboneSmiles: 'N[C@@H](CCCCN)C(=O)', pKaSide: 10.53, sideType: 'basic', residueWeight: 128.17 },
  { code1: 'R', code3: 'Arg', nameZh: '精氨酸', backboneSmiles: 'N[C@@H](CCCNC(=N)N)C(=O)', pKaSide: 12.48, sideType: 'basic', residueWeight: 156.19 },
  { code1: 'H', code3: 'His', nameZh: '组氨酸', backboneSmiles: 'N[C@@H](Cc1c[nH]cn1)C(=O)', pKaSide: 6.00, sideType: 'basic', residueWeight: 137.14 },
];

const AA_BY_1 = new Map(AMINO_ACIDS.map((a) => [a.code1, a]));
const AA_BY_3 = new Map(AMINO_ACIDS.map((a) => [a.code3.toLowerCase(), a]));

export interface PeptideBuildResult {
  sequence1: string;
  sequence3: string;
  length: number;
  smiles: string;
  approxMw: number;
  isoelectricPoint: number;
  netChargePh74: number;
  nTermCap: 'H' | 'Ac';
  cTermCap: 'OH' | 'NH2';
}

function renumberRingClosures(frag: string, offset: number): string {
  // 将片段中的单数字环号 1..9 平移 offset（使用 %NN 语法安全支持超过 9 个环！）
  return frag.replace(/(?<!%)\d/g, (digit) => {
    const num = Number(digit) + offset;
    return num >= 10 ? `%${num}` : String(num);
  });
}

function peptideNetCharge(
  residues: AminoAcidSpec[],
  ph: number,
  nCap: 'H' | 'Ac',
  cCap: 'OH' | 'NH2'
): number {
  let q = 0;
  if (nCap === 'H') q += 1 / (1 + Math.pow(10, ph - 9.69));
  if (cCap === 'OH') q -= 1 / (1 + Math.pow(10, 2.34 - ph));
  for (const r of residues) {
    if (r.pKaSide === null) continue;
    if (r.sideType === 'basic') q += 1 / (1 + Math.pow(10, ph - r.pKaSide));
    else if (r.sideType === 'acidic') q -= 1 / (1 + Math.pow(10, r.pKaSide - ph));
  }
  return q;
}

export function buildPeptideFromSequence(
  rawInput: string,
  options: { nTermCap?: 'H' | 'Ac'; cTermCap?: 'OH' | 'NH2' } = {}
): PeptideBuildResult {
  const nCap = options.nTermCap ?? 'H';
  const cCap = options.cTermCap ?? 'OH';
  const cleaned = rawInput.trim().replace(/^pep:/i, '').trim();
  if (!cleaned) throw new Error('请输入肽链序列（如 AGFV 或 Ala-Gly-Phe-Val）');

  const residues: AminoAcidSpec[] = [];
  if (cleaned.includes('-') || /\s/.test(cleaned) || /^[A-Z][a-z]{2}/.test(cleaned)) {
    const tokens = cleaned.split(/[-\s,]+/).filter(Boolean);
    for (const tok of tokens) {
      const hit = AA_BY_3.get(tok.toLowerCase()) || (tok.length === 1 ? AA_BY_1.get(tok.toUpperCase()) : undefined);
      if (!hit) throw new Error(`未识别的氨基酸残基：${tok}`);
      residues.push(hit);
    }
  } else {
    for (const ch of cleaned.toUpperCase()) {
      const hit = AA_BY_1.get(ch);
      if (!hit) throw new Error(`未识别的单字母氨基酸：${ch}`);
      residues.push(hit);
    }
  }

  if (residues.length === 0) throw new Error('肽链序列为空');
  if (residues.length > 20) {
    throw new Error('原子级 2D/3D 展开建议控制在 20 残基以内以保持交互流畅');
  }

  let ringOffset = 0;
  const parts: string[] = [];
  if (nCap === 'Ac') parts.push('CC(=O)');
  for (const r of residues) {
    const shifted = renumberRingClosures(r.backboneSmiles, ringOffset);
    parts.push(shifted);
    const maxDigit = Math.max(0, ...(r.backboneSmiles.match(/\d/g) ?? []).map(Number));
    ringOffset += maxDigit;
  }
  parts.push(cCap === 'NH2' ? 'N' : 'O');

  const smiles = parts.join('');
  const mw =
    residues.reduce((s, r) => s + r.residueWeight, 0) +
    18.015 +
    (nCap === 'Ac' ? 42.037 : 0) +
    (cCap === 'NH2' ? -0.985 : 0);

  // 二分法精确求解等电点 pI（netCharge(pI) = 0）
  let lo = 0;
  let hi = 14;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (peptideNetCharge(residues, mid, nCap, cCap) > 0) lo = mid;
    else hi = mid;
  }

  return {
    sequence1: residues.map((r) => r.code1).join(''),
    sequence3: residues.map((r) => r.code3).join('-'),
    length: residues.length,
    smiles,
    approxMw: Number(mw.toFixed(2)),
    isoelectricPoint: Number(((lo + hi) / 2).toFixed(2)),
    netChargePh74: Number(peptideNetCharge(residues, 7.4, nCap, cCap).toFixed(2)),
    nTermCap: nCap,
    cTermCap: cCap,
  };
}

// ===== 核酸寡聚体构建器 (DNA / RNA) =====

const BASE_SMILES: Record<string, { nameZh: string; smiles: string; isGC: boolean; mwDelta: number }> = {
  A: { nameZh: '腺嘌呤 (A)', smiles: 'n1cnc2c(N)ncnc12', isGC: false, mwDelta: 313.21 },
  G: { nameZh: '鸟嘌呤 (G)', smiles: 'n1cnc2c(=O)[nH]c(N)nc12', isGC: true, mwDelta: 329.21 },
  C: { nameZh: '胞嘧啶 (C)', smiles: 'n1ccc(N)nc1=O', isGC: true, mwDelta: 289.18 },
  T: { nameZh: '胸腺嘧啶 (T)', smiles: 'n1cc(C)c(=O)[nH]c1=O', isGC: false, mwDelta: 304.20 },
  U: { nameZh: '尿嘧啶 (U)', smiles: 'n1ccc(=O)[nH]c1=O', isGC: false, mwDelta: 306.17 },
};

export interface NucleicBuildResult {
  kind: 'DNA' | 'RNA';
  sequence: string;
  length: number;
  smiles: string;
  approxMw: number;
  gcPercent: number;
  tmCelsius: number;
}

export function buildNucleicFromSequence(
  rawInput: string,
  kind: 'DNA' | 'RNA' = 'DNA'
): NucleicBuildResult {
  const cleaned = rawInput
    .trim()
    .replace(/^(?:dna|rna):/i, '')
    .replace(/5'|3'|-|\s/g, '')
    .toUpperCase();
  if (!cleaned) throw new Error('请输入核酸序列（如 ATGC 或 AUGC）');
  if (cleaned.length > 8) {
    throw new Error('全原子 2D/3D 核酸链建议控制在 8 nt 以内以保证流畅渲染');
  }

  const allowed = kind === 'DNA' ? new Set(['A', 'T', 'G', 'C']) : new Set(['A', 'U', 'G', 'C']);
  for (const ch of cleaned) {
    if (!allowed.has(ch)) {
      throw new Error(`${kind} 序列包含不支持碱基：${ch}`);
    }
  }

  // 构建 5'-OH → (脱氧)核糖-碱基 → 3'-O-P(=O)(O)-O-5'-... → 3'-OH 磷酸二酯链
  let ringOffset = 0;
  const chainParts: string[] = [];
  let gcCount = 0;
  let mw = 0;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const base = BASE_SMILES[ch];
    if (base.isGC) gcCount += 1;
    mw += base.mwDelta + (kind === 'RNA' ? 16.0 : 0);

    const rSugar = ringOffset + 1;
    const baseShifted = renumberRingClosures(base.smiles, ringOffset + 1);
    const maxBaseDigit = Math.max(0, ...(base.smiles.match(/\d/g) ?? []).map(Number));
    ringOffset += 1 + maxBaseDigit;

    const rTag = rSugar >= 10 ? `%${rSugar}` : String(rSugar);
    const oh2 = kind === 'RNA' ? '(O)' : '';
    const prefix5 = i === 0 ? 'O' : 'P(=O)(O)O';
    // 5'-CH2-C4'(ring)-O-C1'(base)-C2'(oh2)-C3'(ring)-O-
    chainParts.push(`${prefix5}C[C@H]${rTag}O[C@H](${baseShifted})[C@@H]${oh2}[C@@H]${rTag}O`);
  }

  const smiles = chainParts.join('');
  const len = cleaned.length;
  const gcPct = (gcCount / len) * 100;
  // Wallace rule for short oligos
  const tm = 2 * (len - gcCount) + 4 * gcCount;

  return {
    kind,
    sequence: cleaned,
    length: len,
    smiles,
    approxMw: Number((mw - 61.96).toFixed(2)),
    gcPercent: Number(gcPct.toFixed(1)),
    tmCelsius: tm,
  };
}


export type HelmPolymerKind = 'PEPTIDE' | 'RNA' | 'CHEM' | 'BLOB';

export interface HelmMonomerNode {
  chainId: string;
  position: number;
  monomer: string;
  repeatLabel?: string;
}

export interface HelmConnectionEdge {
  fromChain: string;
  fromPos: number;
  fromAttachment: string;
  toChain: string;
  toPos: number;
  toAttachment: string;
  kind: 'disulfide' | 'amide-cycle' | 'crosslink';
}

export interface HelmPolymerChain {
  id: string;
  kind: HelmPolymerKind;
  monomers: HelmMonomerNode[];
  isRepeatingSru: boolean;
  repeatRangeLabel?: string;
}

export interface HelmParseResult {
  raw: string;
  chains: HelmPolymerChain[];
  connections: HelmConnectionEdge[];
  totalMonomers: number;
  isCyclic: boolean;
  hasCrosslinks: boolean;
  hasPolymerSru: boolean;
  summaryText: string;
  /** 生成可用于画布/检查器折叠展示的拓扑摘要图（每个单体折叠为超原子节点） */
  foldedMonomerLabels: string[];
}

/**
 * 解析 HELM v2（Hierarchical Editing Language for Macromolecules）大分子与高分子表示法：
 * - 支持 PEPTIDE1{...} / RNA1{...} / CHEM1{...} 多链与分枝单体（如 [dA] / [PEG]）
 * - 支持环肽/二硫键交联段（如 $PEPTIDE1,PEPTIDE1,2:R3-8:R3）
 * - 支持高分子 SRU 重复单元标注（如 CHEM1{[EO]}n 或 PEPTIDE1{A.G}n）
 */
export function parseHelmNotation(rawHelm: string): HelmParseResult {
  const cleaned = rawHelm.trim();
  if (!cleaned) {
    throw new Error('请输入有效的 HELM v2 序列（例如 PEPTIDE1{A.C.G.K.C}$PEPTIDE1,PEPTIDE1,2:R3-5:R3$$$V2.0）');
  }

  // HELM v2 格式: SIMPLE_POLYMERS$CONNECTIONS$EXTENDED_ANNOTATIONS$POLYMER_GROUPS$VERSION
  const sections = cleaned.split('$');
  const polymersSection = sections[0] ?? '';
  const connectionsSection = sections[1] ?? '';

  const chainTokens = polymersSection
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  if (chainTokens.length === 0) {
    throw new Error('HELM 字符串缺少聚合物链定义（如 PEPTIDE1{...} / RNA1{...} / CHEM1{...}）');
  }

  const chains: HelmPolymerChain[] = [];
  const foldedMonomerLabels: string[] = [];

  for (const token of chainTokens) {
    const m = token.match(/^([A-Z]+)(\d+)\{([^}]*)\}([a-zA-Z0-9_-]*)$/);
    if (!m) {
      throw new Error(`无法解析 HELM 聚合物链语法: ${token}`);
    }
    const kind = (m[1] as HelmPolymerKind) || 'CHEM';
    const chainId = `${m[1]}${m[2]}`;
    const body = m[3].trim();
    const sruSuffix = m[4].trim();

    // 切分单体（支持 [mod] 括号内含点号或分枝括号）
    const rawMonomers: string[] = [];
    let buf = '';
    let bracketDepth = 0;
    let parenDepth = 0;
    for (const ch of body) {
      if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
      if (ch === '.' && bracketDepth === 0 && parenDepth === 0) {
        if (buf.trim()) rawMonomers.push(buf.trim());
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) rawMonomers.push(buf.trim());

    const monomers: HelmMonomerNode[] = rawMonomers.map((mono, idx) => {
      const label = mono.replace(/^\[|\]$/g, '');
      foldedMonomerLabels.push(sruSuffix ? `[${label}]${sruSuffix}` : label);
      return {
        chainId,
        position: idx + 1,
        monomer: label,
        repeatLabel: sruSuffix || undefined,
      };
    });

    chains.push({
      id: chainId,
      kind,
      monomers,
      isRepeatingSru: Boolean(sruSuffix),
      repeatRangeLabel: sruSuffix || undefined,
    });
  }

  const connections: HelmConnectionEdge[] = [];
  if (connectionsSection.trim()) {
    const connTokens = connectionsSection
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const ct of connTokens) {
      // 格式: PEPTIDE1,PEPTIDE1,2:R3-8:R3
      const cm = ct.match(/^([A-Z]+\d+),([A-Z]+\d+),(\d+):([A-Za-z0-9]+)-(\d+):([A-Za-z0-9]+)$/);
      if (!cm) continue;
      const fromChain = cm[1];
      const toChain = cm[2];
      const fromPos = Number(cm[3]);
      const fromAttachment = cm[4];
      const toPos = Number(cm[5]);
      const toAttachment = cm[6];

      const c1 = chains.find((c) => c.id === fromChain)?.monomers.find((n) => n.position === fromPos)?.monomer ?? '';
      const c2 = chains.find((c) => c.id === toChain)?.monomers.find((n) => n.position === toPos)?.monomer ?? '';

      let kind: HelmConnectionEdge['kind'] = 'crosslink';
      if (c1.toUpperCase() === 'C' && c2.toUpperCase() === 'C' && fromAttachment === 'R3' && toAttachment === 'R3') {
        kind = 'disulfide';
      } else if (
        (fromAttachment === 'R1' && toAttachment === 'R2') ||
        (fromAttachment === 'R2' && toAttachment === 'R1')
      ) {
        kind = 'amide-cycle';
      }

      connections.push({
        fromChain,
        fromPos,
        fromAttachment,
        toChain,
        toPos,
        toAttachment,
        kind,
      });
    }
  }

  const totalMonomers = chains.reduce((acc, c) => acc + c.monomers.length, 0);
  const isCyclic = connections.some((c) => c.fromChain === c.toChain);
  const hasCrosslinks = connections.length > 0;
  const hasPolymerSru = chains.some((c) => c.isRepeatingSru);

  const chainDesc = chains
    .map((c) => `${c.id}(${c.monomers.length} 单体${c.isRepeatingSru ? `, SRU=${c.repeatRangeLabel}` : ''})`)
    .join(' + ');
  const connDesc =
    connections.length > 0
      ? ` | 交联=${connections.map((c) => `${c.fromChain}:${c.fromPos}-${c.toChain}:${c.toPos}[${c.kind}]`).join(', ')}`
      : '';

  return {
    raw: cleaned,
    chains,
    connections,
    totalMonomers,
    isCyclic,
    hasCrosslinks,
    hasPolymerSru,
    summaryText: `HELM v2 折叠态: ${chainDesc}${connDesc}`,
    foldedMonomerLabels,
  };
}
