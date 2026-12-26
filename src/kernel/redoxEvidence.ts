/**
 * 电极电势统一证据特征：对任意反应物/产物图匹配标准半反应表中的氧化态/还原态物种，
 * 给出可用的 ΔE°、ΔG° 与匹配半反应；未命中表时明确返回 available=false，不用硬编码长度/类别猜测。
 */
import type { ChemGraph } from './types';
import { matchHalfSpecies } from './inorganicRedoxEngine';

export interface RedoxPairEvidence {
  cathodeId: string;
  anodeId: string;
  cathodeLabel: string;
  anodeLabel: string;
  cathodeFormula: string;
  anodeFormula: string;
  deltaE0Volt: number;
  electronsTransferred: number;
  deltaG0KjMol: number;
}

export interface RedoxEvidenceSummary {
  available: boolean;
  pairs: RedoxPairEvidence[];
  note: string;
}

export function evaluateRedoxEvidence(reactants: ChemGraph[], products: ChemGraph[] = []): RedoxEvidenceSummary {
  const toNode = (g: ChemGraph, i: number) => ({
    id: `redox-feature-${i}`,
    title: g.id || `species-${i}`,
    x: 0,
    y: 0,
    notes: '',
    graph: g,
  });
  const reactantMatches = reactants
    .map((g, i) => matchHalfSpecies(toNode(g, i)))
    .filter((m): m is NonNullable<ReturnType<typeof matchHalfSpecies>> => Boolean(m));
  const productMatches = products
    .map((g, i) => matchHalfSpecies(toNode(g, i)))
    .filter((m): m is NonNullable<ReturnType<typeof matchHalfSpecies>> => Boolean(m));

  const pairs: RedoxPairEvidence[] = [];
  for (const ox of reactantMatches.filter((m) => m.role === 'ox')) {
    for (const red of reactantMatches.filter((m) => m.role === 'red')) {
      if (ox.spec.id === red.spec.id) continue;
      const deltaE0 = Math.round((ox.spec.e0Volt - red.spec.e0Volt) * 1000) / 1000;
      if (!Number.isFinite(deltaE0)) continue;
      const n = Math.min(ox.spec.electrons, red.spec.electrons);
      pairs.push({
        cathodeId: ox.spec.id,
        anodeId: red.spec.id,
        cathodeLabel: ox.spec.oxLabel,
        anodeLabel: red.spec.redLabel,
        cathodeFormula: ox.spec.oxFormula,
        anodeFormula: red.spec.redFormula,
        deltaE0Volt: deltaE0,
        electronsTransferred: n,
        deltaG0KjMol: Math.round(-n * 96.485 * deltaE0 * 10) / 10,
      });
    }
  }
  if (pairs.length === 0) {
    return {
      available: false,
      pairs: [],
      note: productMatches.length > 0
        ? '产物命中标准半反应表，但反应物中没有可配对的氧化态 + 还原态半反应；未生成电极电势结论'
        : '反应物未同时命中标准半反应表中的氧化态与还原态物种（表覆盖有限），不应用电极电势硬判',
    };
  }
  pairs.sort((a, b) => Math.abs(b.deltaE0Volt) - Math.abs(a.deltaE0Volt));
  return {
    available: true,
    pairs,
    note: `命中标准电极电势半反应表：ΔE° = ${pairs[0].deltaE0Volt >= 0 ? '+' : ''}${pairs[0].deltaE0Volt} V，ΔG° ≈ ${pairs[0].deltaG0KjMol} kJ/mol（298 K, 1 M 标准态；仅作为热力学特征，不替代动力学/相态判断）`,
  };
}
