/**
 * 生物大分子序列构建引擎（肽链与核酸构建已下沉至纯 Rust `chem-core::biopolymer`，WASM 单一事实来源）。
 */

import {
  buildNucleicFromSequenceWasmSync,
  buildPeptideFromSequenceWasmSync,
} from './chemCoreWasm';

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

export function buildPeptideFromSequence(
  rawInput: string,
  options: { nTermCap?: 'H' | 'Ac'; cTermCap?: 'OH' | 'NH2' } = {}
): PeptideBuildResult {
  const nCap = options.nTermCap ?? 'H';
  const cCap = options.cTermCap ?? 'OH';
  const res = buildPeptideFromSequenceWasmSync(rawInput, nCap, cCap) as PeptideBuildResult | null;
  if (!res) {
    throw new Error('肽链序列编译失败（需先初始化 Rust chem-core WASM 内核或检查序列语法）');
  }
  return res;
}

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
  const res = buildNucleicFromSequenceWasmSync(rawInput, kind) as NucleicBuildResult | null;
  if (!res) {
    throw new Error(`${kind} 序列编译失败（需先初始化 Rust chem-core WASM 内核或检查序列语法）`);
  }
  return res;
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
  foldedMonomerLabels: string[];
}

/**
 * 解析 HELM v2（Hierarchical Editing Language for Macromolecules）大分子与高分子表示法。
 */
export function parseHelmNotation(rawHelm: string): HelmParseResult {
  const cleaned = rawHelm.trim();
  if (!cleaned) {
    throw new Error('请输入有效的 HELM v2 序列（例如 PEPTIDE1{A.C.G.K.C}$PEPTIDE1,PEPTIDE1,2:R3-5:R3$$$V2.0）');
  }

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
