/**
 * 多轨异构反应预测 RRF 共识融合器（Rule + Inorganic GEM + GraphEdit-BE/ONNX + ReactionT5v2 + GFN2-xTB）：
 * - 对多引擎候选按规范组分键归一化聚合并实行 Reciprocal Rank Fusion (RRF)；
 * - 严格执行原子守恒一票否决（非守恒幻觉候选永不晋升 Top-1）；
 * - 区分「多轨共识」「单轨热力学验证」「xTB 分歧仲裁」「拦截幻觉」四种判决级别。
 */

import type { RedoxEvidenceSummary } from './redoxEvidence';
import type {
  ConsensusLevel,
  Stage2ByproductAudit,
  Stage2ByproductItem,
  Stage2CandidateEval,
} from './universalReactionSandbox';

export type ConsensusTrack =
  | 'rule_engine'
  | 'inorganic_gem'
  | 'graphedit_be'
  | 'graphedit_onnx'
  | 'reaction_t5'
  | 'xtb_thermo';

export interface TrackCandidateInput {
  track: ConsensusTrack;
  smiles: string;
  /** 1-based rank within that track */
  rank: number;
  /** Raw probability / confidence in [0, 1] or percentage [0, 100] */
  rawScore: number;
  atomConserved: boolean;
  atomMismatchReason?: string;
  deltaGKjMol?: number | null;
  deltaGSource?: 'GFN2-xTB' | 'L1-BDE-Est' | 'Inorganic-GEM' | 'pKa-Eq' | 'Benson-GA-Est';
  deltaGDaggerKjMol?: number | null;
  barrierSource?: 'GFN2-xTB --path' | 'Barrier-GNN' | 'BEP-Eyring' | null;
  redoxEvidence?: RedoxEvidenceSummary;
  byproducts?: Stage2ByproductItem[];
  byproductAudit?: Stage2ByproductAudit;
  reactionLabel?: string;
  isRuleMatch?: boolean;
  editSummary?: string;
}

export interface MultiTrackFusionResult {
  candidates: Stage2CandidateEval[];
  participatingTracks: ConsensusTrack[];
  consensusSummary: string;
}

const TRACK_WEIGHT: Record<ConsensusTrack, number> = {
  inorganic_gem: 1.25,
  rule_engine: 1.20,
  graphedit_onnx: 1.15,
  xtb_thermo: 1.10,
  graphedit_be: 1.05,
  reaction_t5: 1.00,
};

export const TRACK_LABEL_ZH: Record<ConsensusTrack, string> = {
  rule_engine: '机理规则',
  inorganic_gem: '无机 GEM',
  graphedit_be: '图编辑核',
  graphedit_onnx: '图编辑 ONNX',
  reaction_t5: 'ReactionT5v2',
  xtb_thermo: 'GFN2-xTB',
};

/**
 * 归一化规范 SMILES 组分键（按多重集 multiset 合并主产物与副产物）：
 * - 对所有碎片统一应用双原子/小分子规范映射（如 `H2` -> `[H][H]`, `O2` -> `O=O`）；
 * - 严格保留 `byproducts` 的化学计量重数（`coeff`），禁止用 `!parts.includes(t)` 吞掉多重副产物（如 `2 H2O` vs `1 H2O`）；
 * - 若某副产物缺少 SMILES 但有 `formula`，回退到规范化分子式键防止与无副产物候选撞桶。
 */
export function normalizeConsensusSmilesKey(smiles: string, byproducts?: Stage2ByproductItem[]): string {
  const parts = smiles
    .split('.')
    .map((s) => normalizeConsensusFragmentSmiles(s.trim()))
    .filter(Boolean);
  if (byproducts && byproducts.length > 0) {
    for (const bp of byproducts) {
      const mult = Math.max(1, Math.round(Number(bp.coeff) || 1));
      const rawSmi = bp.smiles?.trim() ?? '';
      if (rawSmi) {
        const subs = rawSmi
          .split('.')
          .map((sub) => normalizeConsensusFragmentSmiles(sub.trim()))
          .filter(Boolean);
        for (let m = 0; m < mult; m++) {
          for (const t of subs) {
            parts.push(t);
          }
        }
      } else if (bp.formula && bp.formula.trim()) {
        const fKey = `__formula__:${bp.formula.trim()}`;
        for (let m = 0; m < mult; m++) {
          parts.push(fKey);
        }
      }
    }
  }
  return parts.sort().join('.');
}

function estimateBracketNetCharge(smilesFrag: string): number {
  let net = 0;
  let i = 0;
  while (i < smilesFrag.length) {
    if (smilesFrag[i] === '[') {
      const close = smilesFrag.indexOf(']', i + 1);
      if (close < 0) break;
      const body = smilesFrag.slice(i + 1, close);
      // Match trailing +n, ++, +, -n, --, - (after atom symbol and optional H count)
      const m = body.match(/([+-])(\d+|[+-]*)$/);
      if (m) {
        const sign = m[1] === '+' ? 1 : -1;
        const tail = m[2] ?? '';
        if (/^\d+$/.test(tail)) {
          net += sign * parseInt(tail, 10);
        } else {
          // e.g. ++ -> +2, -- -> -2, + -> +1
          const sameSignCount = 1 + [...tail].filter((c) => c === m[1]).length;
          net += sign * sameSignCount;
        }
      }
      i = close + 1;
    } else {
      i += 1;
    }
  }
  return net;
}

/**
 * 将多组分 SMILES（如 `SC#N.[K+].FC(F)(F)C(=O)[O-]` 或 `CCCCN=[N+]=[N-].[Na+].[Br-]`）
 * 拆分为若干个独立化学物种 SMILES：
 * - 电中性共价分子（即使含内盐两性离子）各自独立成一张卡片；
 * - 净带电的阳离子与阴离子片段按电中性配对为独立盐卡片（如 `[K+].FC(F)(F)C(=O)[O-]` 或 `[Na+].[Br-]`）。
 */
const RAW_DIATOMIC_SMILES_MAP: Record<string, string> = {
  Br2: 'BrBr',
  Cl2: 'ClCl',
  I2: 'II',
  F2: 'FF',
  N2: 'N#N',
  O2: 'O=O',
  H2: '[H][H]',
};

function normalizeConsensusFragmentSmiles(frag: string): string {
  return RAW_DIATOMIC_SMILES_MAP[frag] ?? frag;
}

export function splitMultiComponentSmilesIntoSpecies(smiles: string): string[] {
  const frags = smiles
    .split('.')
    .map((s) => normalizeConsensusFragmentSmiles(s.trim()))
    .filter(Boolean);
  if (frags.length <= 1) return frags;

  const neutrals: string[] = [];
  const cations: Array<{ smi: string; q: number }> = [];
  const anions: Array<{ smi: string; q: number }> = [];

  for (const frag of frags) {
    const q = estimateBracketNetCharge(frag);
    if (q === 0) {
      neutrals.push(frag);
    } else if (q > 0) {
      cations.push({ smi: frag, q });
    } else {
      anions.push({ smi: frag, q: -q });
    }
  }

  const salts: string[] = [];
  while (cations.length > 0 && anions.length > 0) {
    const cat = cations.shift()!;
    const an = anions.shift()!;
    if (cat.q === an.q) {
      salts.push(`${cat.smi}.${an.smi}`);
    } else if (cat.q > an.q) {
      // e.g. Ca2+ + Cl- (+ second Cl- if present)
      const pack = [cat.smi, an.smi];
      let rem = cat.q - an.q;
      while (rem > 0 && anions.length > 0) {
        const nextAn = anions.shift()!;
        pack.push(nextAn.smi);
        rem -= nextAn.q;
      }
      salts.push(pack.join('.'));
    } else {
      const pack = [cat.smi];
      let rem = an.q - cat.q;
      while (rem > 0 && cations.length > 0) {
        const nextCat = cations.shift()!;
        pack.push(nextCat.smi);
        rem -= nextCat.q;
      }
      pack.push(an.smi);
      salts.push(pack.join('.'));
    }
  }

  const leftover = [...cations.map((c) => c.smi), ...anions.map((a) => a.smi)];
  if (leftover.length > 0) {
    salts.push(leftover.join('.'));
  }

  // Prefer organic/neutral molecules first, or salts if all neutral molecules are light byproducts (HSCN etc.)
  const sortedNeutrals = [...neutrals].sort((a, b) => b.length - a.length);
  return [...sortedNeutrals, ...salts];
}

function toUnitConfidence(score: number): number {
  if (!Number.isFinite(score)) return 0.5;
  if (score > 1.0) return Math.min(0.999, Math.max(0, score / 100));
  return Math.min(0.999, Math.max(0, score));
}

export function clampPercentConfidence(pctOrUnit: number, isUnit = false): number {
  const pct = isUnit ? pctOrUnit * 100 : pctOrUnit;
  if (!Number.isFinite(pct)) return 0;
  return Math.round(Math.min(99.9, Math.max(0, pct)) * 10) / 10;
}

export function fuseMultiTrackCandidates(
  inputs: TrackCandidateInput[],
  opts: { topK?: number; redoxEvidence?: RedoxEvidenceSummary } = {}
): MultiTrackFusionResult {
  const topK = opts.topK ?? 6;
  const participatingSet = new Set<ConsensusTrack>();
  for (const inp of inputs) {
    participatingSet.add(inp.track);
  }
  const participatingTracks = [...participatingSet];

  if (inputs.length === 0) {
    return {
      candidates: [],
      participatingTracks,
      consensusSummary: '当前无可用轨道候选',
    };
  }

  interface Bucket {
    key: string;
    items: TrackCandidateInput[];
    tracks: Set<ConsensusTrack>;
    conservedTracks: Set<ConsensusTrack>;
    rrfScore: number;
    bestItem: TrackCandidateInput;
  }

  const buckets = new Map<string, Bucket>();
  const K_RRF = 10;

  for (const inp of inputs) {
    const key = normalizeConsensusSmilesKey(inp.smiles, inp.byproducts) || inp.smiles.trim();
    const w = TRACK_WEIGHT[inp.track] ?? 1.0;
    const rankContribution = (inp.atomConserved ? 1.0 : 0.15) * (w / (K_RRF + Math.max(1, inp.rank)));

    const existing = buckets.get(key);
    if (!existing) {
      const tracks = new Set<ConsensusTrack>([inp.track]);
      const conservedTracks = new Set<ConsensusTrack>(inp.atomConserved ? [inp.track] : []);
      buckets.set(key, {
        key,
        items: [inp],
        tracks,
        conservedTracks,
        rrfScore: rankContribution,
        bestItem: inp,
      });
    } else {
      existing.items.push(inp);
      const firstFromTrack = !existing.tracks.has(inp.track);
      existing.tracks.add(inp.track);
      if (inp.atomConserved) existing.conservedTracks.add(inp.track);
      if (firstFromTrack) existing.rrfScore += rankContribution;

      // 选择更优代表条目：优先守恒、有 GFN2-xTB ΔG、非多点混合片段、高原始置信度
      const prev = existing.bestItem;
      const preferCurr =
        (!prev.atomConserved && inp.atomConserved) ||
        (prev.atomConserved === inp.atomConserved &&
          ((inp.deltaGSource === 'GFN2-xTB' && prev.deltaGSource !== 'GFN2-xTB') ||
            (inp.deltaGKjMol !== null &&
              inp.deltaGKjMol !== undefined &&
              (prev.deltaGKjMol === null || prev.deltaGKjMol === undefined)) ||
            toUnitConfidence(inp.rawScore) > toUnitConfidence(prev.rawScore)));
      if (preferCurr) {
        existing.bestItem = inp;
      }
    }
  }

  const conservedBuckets = [...buckets.values()].filter((b) => b.conservedTracks.size > 0);
  const distinctConservedTracks = new Set<ConsensusTrack>();
  for (const b of conservedBuckets) {
    for (const t of b.conservedTracks) distinctConservedTracks.add(t);
  }
  const hasMultipleAgreeingOrDisagreeingTracks = distinctConservedTracks.size >= 2;
  const hasDisagreementAmongConserved =
    hasMultipleAgreeingOrDisagreeingTracks &&
    conservedBuckets.every((b) => b.conservedTracks.size < distinctConservedTracks.size) &&
    conservedBuckets.length >= 2;

  const evaluated: Array<{ evalItem: Stage2CandidateEval; sortKey: number }> = [];
  for (const b of buckets.values()) {
    const rep = b.bestItem;
    const conserved = b.conservedTracks.size > 0;
    const trackNames = [...b.tracks].map((t) => TRACK_LABEL_ZH[t] ?? t);

    // 合并所有条目中的最优热力学值
    const bestDgItem =
      b.items.find((x) => x.deltaGSource === 'GFN2-xTB' && x.deltaGKjMol !== null && x.deltaGKjMol !== undefined) ??
      b.items.find((x) => x.deltaGKjMol !== null && x.deltaGKjMol !== undefined);
    const deltaGKjMol = bestDgItem?.deltaGKjMol ?? rep.deltaGKjMol ?? null;
    const deltaGSource = bestDgItem?.deltaGSource ?? rep.deltaGSource ?? 'L1-BDE-Est';
    const deltaGDaggerKjMol =
      b.items.find((x) => x.deltaGDaggerKjMol !== null && x.deltaGDaggerKjMol !== undefined)?.deltaGDaggerKjMol ??
      rep.deltaGDaggerKjMol ??
      null;
    const barrierSource =
      b.items.find((x) => x.barrierSource)?.barrierSource ?? rep.barrierSource ?? null;

    let consensusLevel: ConsensusLevel;
    let consensusNote: string;
    if (!conserved) {
      consensusLevel = 'hallucination_rejected';
      consensusNote = rep.atomMismatchReason
        ? `原子守恒拦截（${rep.atomMismatchReason}），禁止晋升 Top-1`
        : '候选违背原子守恒或存在非法碎片，已拦截';
    } else if (b.conservedTracks.size >= 2) {
      consensusLevel = 'multi_track_consensus';
      consensusNote = `${[...b.conservedTracks].map((t) => TRACK_LABEL_ZH[t]).join(' + ')} 多轨交叉命中同一守恒产物`;
    } else if (hasDisagreementAmongConserved && (deltaGSource === 'GFN2-xTB' || deltaGKjMol !== null)) {
      consensusLevel = 'disputed_xtb_arbitrated';
      consensusNote =
        deltaGSource === 'GFN2-xTB'
          ? `多模型存在分歧，经 GFN2-xTB 热力学裁决（ΔG ≈ ${deltaGKjMol ?? '?'} kJ/mol）`
          : `多模型存在分歧，按守恒性与热力学优势排序（ΔG ≈ ${deltaGKjMol ?? '?'} kJ/mol）`;
    } else {
      consensusLevel = 'single_track_verified';
      consensusNote = rep.editSummary
        ? `${trackNames.join(' / ')} 守恒验证（${rep.editSummary}）`
        : `${trackNames.join(' / ')} 原子守恒验证通过`;
    }

    const maxUnitRaw = Math.max(...b.items.map((x) => toUnitConfidence(x.rawScore)));
    const consensusBoost = b.conservedTracks.size >= 2 ? 0.08 : 0.0;
    const thermoPenalty =
      deltaGKjMol !== null && deltaGKjMol > 20 ? -0.18 : deltaGKjMol !== null && deltaGKjMol < -15 ? 0.04 : 0.0;
    const conservedPenalty = conserved ? 0.0 : -0.35;
    // 统一电极电势热力学特征：标准半反应证据（ΔE° / ΔG°）直接进入置信度与排序键，
    // 不再只作为报告附注；未命中标准半反应表时不影响分数。
    const redoxEvidence = opts.redoxEvidence?.available ? opts.redoxEvidence : undefined;
    const redoxDeltaG = redoxEvidence?.pairs[0]?.deltaG0KjMol ?? null;
    const redoxScoreBonus = redoxDeltaG === null ? 0 : redoxDeltaG < 0 ? 0.03 : -0.06;
    const redoxSortBonus = redoxDeltaG === null ? 0 : redoxDeltaG < 0 ? 0.08 : -0.12;
    const finalUnit = Math.min(0.999, Math.max(0.05, maxUnitRaw + consensusBoost + thermoPenalty + conservedPenalty + redoxScoreBonus));

    // RRF 排序键：守恒永远大于非守恒；同为守恒时考虑 RRF 分 + 热力学放能 + 电极电势热力学特征辅助裁决
    const thermoTie = deltaGKjMol !== null ? -deltaGKjMol * 0.0005 : 0;
    const consensusTierBonus = b.conservedTracks.size >= 2 ? 1.0 : 0.0;
    const sortKey = (conserved ? 10.0 : 0.0) + consensusTierBonus + b.rrfScore + thermoTie + redoxSortBonus;

    evaluated.push({
      sortKey,
      evalItem: {
        smiles: rep.smiles,
        score: clampPercentConfidence(finalUnit, true),
        deltaGKjMol,
        deltaGSource,
        deltaGDaggerKjMol,
        barrierSource,
        reactionLabel: rep.reactionLabel ?? trackNames.join(' + '),
        isRuleMatch: rep.isRuleMatch,
        atomMismatchWarning: conserved ? undefined : rep.atomMismatchReason ?? '原子不守恒（已拦截）',
        byproducts: rep.byproducts,
        byproductAudit: rep.byproductAudit,
        consensusLevel,
        consensusNote,
        tracks: trackNames,
        ...(redoxEvidence ? { redoxEvidence } : {}),
      },
    });
  }

  evaluated.sort((a, b) => b.sortKey - a.sortKey);
  const candidates = evaluated.slice(0, topK).map((e) => e.evalItem);

  const top = candidates[0];
  let consensusSummary = '未产生有效候选';
  if (top) {
    if (top.consensusLevel === 'multi_track_consensus') {
      consensusSummary = `多轨共识达成：${top.consensusNote}`;
    } else if (top.consensusLevel === 'disputed_xtb_arbitrated') {
      consensusSummary = top.consensusNote ?? '多轨分歧已由热力学仲裁';
    } else if (top.consensusLevel === 'hallucination_rejected') {
      consensusSummary = '全部 ML 候选均违背原子守恒并被拦截，建议检查反应物与条件';
    } else {
      consensusSummary = top.consensusNote ?? '单轨守恒验证完成';
    }
  }

  return {
    candidates,
    participatingTracks,
    consensusSummary,
  };
}
