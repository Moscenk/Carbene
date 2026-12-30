/**
 * Pure TypeScript layout metrics for `kΠₘⁿ` delocalized π formula labels (zero React/DOM).
 * Strictly uses real measured Sarasa UI SC glyph widths from `geometry.ts`.
 */
import { measureSarasaTextWidth } from '../geometry';

export interface PiTermMetric {
  count: number;
  centers: number;
  piElectrons: number;
}

export interface PiFormulaLayoutResult {
  totalWidth: number;
  plusWidth: number;
  countGap: number;
  piGlyphWidth: number;
  idxGap: number;
  terms: Array<{
    countText: string;
    countWidth: number;
    idxWidth: number;
    termWidth: number;
    offsetX: number;
    countRightX: number;
    piX: number;
    idxX: number;
  }>;
  centerDeltaPx: number;
}

const SUB_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
};

function toSub(n: number): string {
  return String(n).split('').map((c) => SUB_MAP[c] ?? c).join('');
}

/**
 * Compute exact ink width and horizontal centering offsets for a sum of `kΠₘⁿ` terms.
 * Guarantees right-aligned coefficients separated from `Π` by `countGap = 0.1F + 0.5*sw`.
 */
export function layoutPiFormulaTerms(
  terms: PiTermMetric[],
  fontSize: number,
  idxFontSize: number,
  strokeWidth = 0
): PiFormulaLayoutResult {
  const piGlyphWidth = measureSarasaTextWidth('Π', fontSize);
  const plusWidth = measureSarasaTextWidth(' + ', fontSize);
  const countGap = fontSize * 0.1 + strokeWidth * 0.5;
  const idxGap = strokeWidth * 0.5;

  const widths = terms.map((t) => {
    const countText = t.count > 1 ? String(t.count) : '';
    const countWidth = countText ? measureSarasaTextWidth(countText, fontSize) + strokeWidth : 0;
    const idxWidth = Math.max(
      measureSarasaTextWidth(toSub(t.centers), idxFontSize),
      measureSarasaTextWidth(toSub(t.piElectrons), idxFontSize)
    );
    const termWidth =
      (countText ? countWidth + countGap : 0) + piGlyphWidth + idxGap + idxWidth;
    return { countText, countWidth, idxWidth, termWidth };
  });

  const totalWidth =
    widths.reduce((acc, w) => acc + w.termWidth, 0) + Math.max(0, widths.length - 1) * plusWidth;
  let cursor = -totalWidth * 0.5;
  const outTerms = widths.map((w, i) => {
    if (i > 0) cursor += plusWidth;
    const offsetX = cursor;
    const piX = w.countText ? cursor + w.countWidth + countGap : cursor;
    const countRightX = piX - countGap;
    const idxX = piX + piGlyphWidth + idxGap;
    cursor += w.termWidth;
    return {
      ...w,
      offsetX,
      countRightX,
      piX,
      idxX,
    };
  });

  const leftEdge = outTerms.length > 0 ? outTerms[0].offsetX : 0;
  const rightEdge = outTerms.length > 0 ? cursor : 0;
  const centerDeltaPx = Math.abs((leftEdge + rightEdge) * 0.5);

  return {
    totalWidth,
    plusWidth,
    countGap,
    piGlyphWidth,
    idxGap,
    terms: outTerms,
    centerDeltaPx,
  };
}
