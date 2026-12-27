/**
 * 反应动力学观察窗策略（用户可配置，界面与自动写入唯一依据）。
 * 默认 24 h；所有阈值比较都应显式传入，不在规则/渲染层暗藏魔法数字。
 */
export interface ReactionHalfLifePreset {
  key: string;
  label: string;
  seconds: number;
}

export const REACTION_HALF_LIFE_PRESETS: ReactionHalfLifePreset[] = [
  { key: '30m', label: '30 min', seconds: 30 * 60 },
  { key: '3h', label: '3 h', seconds: 3 * 3600 },
  { key: '24h', label: '24 h', seconds: 24 * 3600 },
  { key: '1w', label: '1 周', seconds: 7 * 86400 },
  { key: '1mo', label: '1 月', seconds: 30 * 86400 },
  { key: '1y', label: '1 年', seconds: 365 * 86400 },
];

export const DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC = 24 * 3600;
export const MIN_REACTION_HALF_LIFE_THRESHOLD_SEC = 60;
export const MAX_REACTION_HALF_LIFE_THRESHOLD_SEC = 10 * 365 * 86400;

export function clampReactionHalfLifeThresholdSec(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC;
  return Math.round(Math.max(MIN_REACTION_HALF_LIFE_THRESHOLD_SEC, Math.min(MAX_REACTION_HALF_LIFE_THRESHOLD_SEC, n)));
}

export function formatReactionHalfLifeThreshold(seconds: number): string {
  const raw = Number(seconds);
  if (Number.isFinite(raw) && raw >= 0 && raw < 60) {
    if (raw < 1e-3) return '< 1 ms';
    if (raw < 1) return `${Math.max(1, Math.round(raw * 1000))} ms`;
    return `${raw < 10 ? raw.toFixed(1) : Math.round(raw)} s`;
  }
  const s = clampReactionHalfLifeThresholdSec(seconds);
  if (s < 3600) return `${Math.round(s / 60)} 分钟`;
  if (s < 86400) return `${(s / 3600).toFixed(s % 3600 === 0 ? 0 : 1)} 小时`;
  if (s < 7 * 86400) return `${(s / 86400).toFixed(s % 86400 === 0 ? 0 : 1)} 天`;
  if (s < 30 * 86400) return `${(s / 604800).toFixed(s % 604800 === 0 ? 0 : 1)} 周`;
  if (s < 365 * 86400) return `${(s / (30 * 86400)).toFixed(s % (30 * 86400) === 0 ? 0 : 1)} 个月`;
  return `${(s / (365 * 86400)).toFixed(s % (365 * 86400) === 0 ? 0 : 1)} 年`;
}

export function findMatchingHalfLifePresetIndex(seconds: number): number {
  const s = clampReactionHalfLifeThresholdSec(seconds);
  return REACTION_HALF_LIFE_PRESETS.findIndex((p) => Math.abs(p.seconds - s) < 1);
}

/** 24 h 等观察窗内的累计转化率（一级动力学近似，仅供 UI/策略参考；半衰期未知返回 null） */
export function conversionWithinWindow(halfLifeSeconds: number | null | undefined, windowSeconds: number): number | null {
  if (halfLifeSeconds === null || halfLifeSeconds === undefined || !Number.isFinite(halfLifeSeconds) || halfLifeSeconds < 0) return null;
  const w = clampReactionHalfLifeThresholdSec(windowSeconds);
  // 0 秒表示数值上已瞬时完成（<1 ms 的极快反应），不是“未计算”。
  if (halfLifeSeconds === 0) return 1;
  return 1 - Math.pow(2, -w / halfLifeSeconds);
}

/** 25 °C 参考下由 Eyring 方程反算的 ΔG‡（kJ/mol）；仅用于解释时间窗，不参与反应能垒预测本身 */
export function eyringBarrierForHalfLifeSeconds(halfLifeSeconds: number, tempK = 298.15): number | null {
  if (!Number.isFinite(halfLifeSeconds) || halfLifeSeconds <= 0 || !Number.isFinite(tempK) || tempK <= 0) return null;
  const kbOverH = 2.083661912e10; // kB/h (s^-1 K^-1)
  const k = Math.LN2 / halfLifeSeconds;
  const barrierJ = 8.314462618 * tempK * Math.log((kbOverH * tempK) / k);
  return Math.round((barrierJ / 1000) * 10) / 10;
}
export function eyringBarrierForHalfLifeKcal(halfLifeSeconds: number, tempK = 298.15): number | null {
  const kJ = eyringBarrierForHalfLifeSeconds(halfLifeSeconds, tempK);
  return kJ === null ? null : Math.round((kJ / 4.184) * 10) / 10;
}

/** 由 给定温度下的能垒反算 Eyring 半衰期（秒）；用于把只带 ΔG‡ 的结果接入统一观察窗策略 */
export function eyringHalfLifeSecondsFromBarrier(barrierKjMol: number, tempK = 298.15): number | null {
  if (!Number.isFinite(barrierKjMol) || barrierKjMol < 0 || !Number.isFinite(tempK) || tempK <= 0) return null;
  const kbOverH = 2.083661912e10;
  const k = kbOverH * tempK * Math.exp(-(barrierKjMol * 1000) / (8.314462618 * tempK));
  if (!Number.isFinite(k) || k <= 0) return Infinity;
  const t = Math.LN2 / k;
  return Number.isFinite(t) ? t : Infinity;
}

export type ReactionTimescaleZone = 'reactive' | 'slow_gray' | 'kinetically_inert' | 'unknown';

export interface ReactionTimescaleClassification {
  zone: ReactionTimescaleZone;
  /** 超过用户观察窗但不超过 1 年：极缓慢/长期风险灰区，不可直接判“不反应” */
  halfLifeSeconds: number | null;
  thresholdSeconds: number;
  conversion: number | null;
  reason: string;
}

export const INERT_ONE_YEAR_SECONDS = 365 * 86400;

export function classifyReactionTimescale(halfLifeSeconds: number | null | undefined, thresholdSeconds: number): ReactionTimescaleClassification {
  const threshold = clampReactionHalfLifeThresholdSec(thresholdSeconds);
  const h = halfLifeSeconds !== null && halfLifeSeconds !== undefined && Number.isFinite(halfLifeSeconds) && halfLifeSeconds >= 0 ? halfLifeSeconds : null;
  const conversion = conversionWithinWindow(h, threshold);
  if (h === null) {
    return { zone: 'unknown', halfLifeSeconds: null, thresholdSeconds: threshold, conversion: null, reason: '半衰期未计算，不能判定时间尺度，请在扩展信息中手动确认' };
  }
  if (h <= threshold) {
    const halfLifeText = h === 0 ? '< 1 ms（瞬时）' : formatReactionHalfLifeThreshold(h);
    return { zone: 'reactive', halfLifeSeconds: h, thresholdSeconds: threshold, conversion, reason: `半衰期 ${halfLifeText} 在观察窗 ${formatReactionHalfLifeThreshold(threshold)} 内（窗口内转化率约 ${((conversion ?? 0) * 100).toFixed(1)}%），按可反应处理` };
  }
  if (h <= INERT_ONE_YEAR_SECONDS) {
    return { zone: 'slow_gray', halfLifeSeconds: h, thresholdSeconds: threshold, conversion, reason: `极缓慢/长期风险灰区：半衰期 ${formatReactionHalfLifeThreshold(h)} 超过观察窗 ${formatReactionHalfLifeThreshold(threshold)} 但不足 1 年（窗口内转化率约 ${((conversion ?? 0) * 100).toFixed(1)}%）；可能需加热加速，长期存放/安全评估仍需注意，仅在扩展信息显示，手动确认可写入` };
  }
  return { zone: 'kinetically_inert', halfLifeSeconds: h, thresholdSeconds: threshold, conversion, reason: `该温度下半衰期 ${formatReactionHalfLifeThreshold(h)} 超过 1 年，按实质不反应处理（窗口内转化率约 ${((conversion ?? 0) * 100).toFixed(1)}%）；仅在扩展信息显示，手动确认可写入` };
}

export interface ReactionMaterializationDecision {
  autoMaterialize: boolean;
  halfLifeSeconds: number | null;
  conversion: number | null;
  reason: string;
}

/**
 * 自动写入画布的统一判定。阈值来自用户设置；不把“慢”说成“绝对不反应”。
 * - 无半衰期数据：不自动写（需要在扩展信息中展示并可手动写入）；
 * - 半衰期 > 观察窗：不自动写，标注超出观察窗；
 * - 否则允许自动写，由调用方再叠加守恒/置信度/冲突门。
 */
export function decideReactionAutoMaterialization(
  halfLifeSeconds: number | null | undefined,
  thresholdSeconds: number
): ReactionMaterializationDecision {
  const cls = classifyReactionTimescale(halfLifeSeconds, thresholdSeconds);
  return {
    autoMaterialize: cls.zone === 'reactive',
    halfLifeSeconds: cls.halfLifeSeconds,
    conversion: cls.conversion,
    reason: cls.reason,
  };
}
