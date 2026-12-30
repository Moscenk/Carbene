import { materializeSuperatomsForCompute } from '../editor2d/superatoms';
import type { ChemGraph } from './types';

export interface IonizableSite {
  atomId: number;
  kind: 'acidic' | 'basic';
  groupLabel: string;
  pka: number;
  basePka: number;
  substituentShift: number;
  rationale: string;
}

export interface MicrospeciesPoint {
  ph: number;
  /** 从最质子化态到最去质子化态的摩尔分数 (0..1) */
  fractions: number[];
  netCharge: number;
}

export interface PkaMicrospeciesReport {
  sites: IonizableSite[];
  acidicPkas: number[];
  basicPkas: number[];
  speciesLabels: string[];
  curve: MicrospeciesPoint[];
  dominantAtPh74: { label: string; fractionPct: number; netCharge: number };
  isoelectricPoint: number | null;
}

export interface ConditionRecommendation {
  goal: string;
  recommendedBaseOrReagent: string;
  solvent: string;
  tempRange: string;
  rationale: string;
  warnings: string[];
}

/** 找出图中所有的 5 元环（用于区分咪唑、吡唑、吡咯等杂芳环） */
function findFiveMemberedRings(
  atomIds: number[],
  adj: Map<number, Array<{ to: number; order: number }>>
): number[][] {
  const rings: number[][] = [];
  const seen = new Set<string>();

  for (const start of atomIds) {
    const dfs = (cur: number, path: number[]) => {
      if (path.length === 5) {
        if ((adj.get(cur) ?? []).some((e) => e.to === start)) {
          const key = [...path].sort((a, b) => a - b).join(',');
          if (!seen.has(key)) {
            seen.add(key);
            rings.push([...path]);
          }
        }
        return;
      }
      for (const e of adj.get(cur) ?? []) {
        if (e.to < start) continue;
        if (path.includes(e.to)) continue;
        path.push(e.to);
        dfs(e.to, path);
        path.pop();
      }
    };
    dfs(start, [start]);
  }
  return rings;
}

/**
 * 基于 Hammett 电子效应 (σ_m/σ_p)、Taft 诱导效应 (σ*) 与邻位立体位阻修正估算分子的可电离位点 pKa，
 * 并用精确 Henderson–Hasselbalch 方程计算 pH 0–14 微物种分布曲线与等电点 (pI)。
 * 自动将折叠态超原子（如 Boc/COOH/NO2/CF3/Ts）物化后再计算，与展开态 100% 一致。
 */
export function predictPkaAndMicrospecies(rawGraph: ChemGraph): PkaMicrospeciesReport {
  const graph = materializeSuperatomsForCompute(rawGraph);
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order });
    adj.get(b.to)?.push({ to: b.from, order: b.order });
  }

  const isCarbonylCarbon = (cid: number): boolean => {
    const c = amap.get(cid);
    if (!c || c.atomic_num !== 6) return false;
    return (adj.get(cid) ?? []).some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
  };

  const isSulfonylSulfur = (sid: number): boolean => {
    const s = amap.get(sid);
    if (!s || s.atomic_num !== 16) return false;
    const doubleOs = (adj.get(sid) ?? []).filter(
      (e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8
    );
    return doubleOs.length >= 2;
  };

  const hasProton = (atomId: number): boolean => {
    const a = amap.get(atomId);
    if (!a) return false;
    const nbs = adj.get(atomId) ?? [];
    return (a.implicit_h || 0) >= 1 || nbs.some((e) => amap.get(e.to)?.atomic_num === 1);
  };

  // BFS 计算到指定原子的键距，用于累加邻/间/对位拉电子与给电子取代基效应
  const bfsDistances = (startId: number, maxDepth = 5): Map<number, number> => {
    const dist = new Map<number, number>([[startId, 0]]);
    const q: number[] = [startId];
    while (q.length > 0) {
      const cur = q.shift()!;
      const d = dist.get(cur)!;
      if (d >= maxDepth) continue;
      for (const e of adj.get(cur) ?? []) {
        if (!dist.has(e.to)) {
          dist.set(e.to, d + 1);
          q.push(e.to);
        }
      }
    }
    return dist;
  };

  // 估算某原子周围的电子拉扯修正 ΔpKa（吸电子基使酸更强 ΔpKa < 0，使碱更弱 ΔpKa < 0）
  const computeElectronicShift = (
    siteAtomId: number,
    excludeIds: Set<number>,
    opts?: { aromaticAnchorId?: number; stericMode?: 'benzoic' | 'aniline' | 'phenol' }
  ): { delta: number; notes: string[] } => {
    const dist = bfsDistances(siteAtomId, 5);
    let delta = 0;
    const notes: string[] = [];

    for (const a of graph.atoms) {
      if (excludeIds.has(a.id)) continue;
      const d = dist.get(a.id);
      if (d === undefined || d === 0) continue;

      // 卤素强吸电子诱导效应 (-I)：按电负性加权 Taft 诱导常数 σ*（F > Cl > Br > I）
      if (a.atomic_num === 9 || a.atomic_num === 17 || a.atomic_num === 35 || a.atomic_num === 53) {
        const sym = a.atomic_num === 9 ? 'F' : a.atomic_num === 17 ? 'Cl' : a.atomic_num === 35 ? 'Br' : 'I';
        const alphaBase =
          a.atomic_num === 9 ? -1.45 : a.atomic_num === 17 ? -1.25 : a.atomic_num === 35 ? -1.15 : -0.95;
        const weight = d <= 3 ? alphaBase : d === 4 ? alphaBase * 0.52 : alphaBase * 0.28;
        delta += weight;
        notes.push(`${sym}(距${d}键 ${weight.toFixed(2)})`);
      }

      // 硝基 -NO2 极强吸电子效应 (-I, -M)；对位/邻位酚与芳胺受直接共轭共振 σ⁻ 效应显著强化
      if (a.atomic_num === 7 && a.formal_charge === 1 && d <= 5) {
        const isNitro = (adj.get(a.id) ?? []).filter((e) => amap.get(e.to)?.atomic_num === 8).length >= 2;
        if (isNitro && (opts?.stericMode === 'phenol' || opts?.stericMode === 'aniline') && (d === 3 || d === 5)) {
          const weight = opts.stericMode === 'phenol' ? -2.8 : -2.2;
          delta += weight;
          notes.push(`NO₂(-M σ⁻共轭 ${weight.toFixed(2)})`);
        } else {
          const weight = d <= 3 ? -1.8 : -1.0;
          delta += weight;
          notes.push(`NO₂(${weight.toFixed(2)})`);
        }
      }

      // 邻位酚羟基对水杨酸羧基的分子内氢键稳定化（显著增强羧基酸性 ~ -1.15 pKa）
      if (a.atomic_num === 8 && (a.implicit_h || 0) >= 1 && d === 4) {
        const nbs = adj.get(a.id) ?? [];
        const isPhenolicNeighbor = nbs.some((e) => amap.get(e.to)?.atomic_num === 6);
        if (isPhenolicNeighbor) {
          delta -= 1.15;
          notes.push('邻位-OH 分子内氢键稳定(-1.15)');
        }
      }
      // 对位/邻位甲氧基等烷氧基给电子共轭效应 (+M)：显著增强芳胺碱性（如对甲氧基苯胺 pKaH ≈ 5.3）
      if (opts?.stericMode === 'aniline' && a.atomic_num === 8 && (a.implicit_h || 0) === 0 && (d === 3 || d === 5)) {
        const oNbs = adj.get(a.id) ?? [];
        if (oNbs.filter((e) => amap.get(e.to)?.atomic_num === 6).length === 2) {
          const weight = 0.65;
          delta += weight;
          notes.push(`-OR 给电子共轭(+${weight.toFixed(2)})`);
        }
      }
    }
    if (opts?.aromaticAnchorId !== undefined && opts.stericMode) {
      const ringNbs = (adj.get(opts.aromaticAnchorId) ?? [])
        .map((e) => e.to)
        .filter((id) => !excludeIds.has(id) && amap.get(id)?.atomic_num === 6);
      let substitutedOrthoCount = 0;
      for (const orthoC of ringNbs) {
        const orthoExocyclic = (adj.get(orthoC) ?? []).filter((e) => {
          if (e.to === opts.aromaticAnchorId) return false;
          const nb = amap.get(e.to);
          if (!nb || nb.atomic_num === 1) return false;
          // 排除环上另一个碳（邻位芳环碳有两个环内邻居）
          const nbRingDegree = (adj.get(e.to) ?? []).filter(
            (x) => x.order >= 1.5 && amap.get(x.to)?.atomic_num === 6
          ).length;
          return nb.atomic_num !== 6 || nbRingDegree === 0;
        });
        if (orthoExocyclic.length > 0) substitutedOrthoCount++;
      }
      if (substitutedOrthoCount >= 2) {
        const stericShift = opts.stericMode === 'benzoic' ? -0.45 : -0.6;
        delta += stericShift;
        notes.push(`2,6-邻位双取代立体位阻扭转(${stericShift.toFixed(2)})`);
      }
    }

    return { delta: Math.round(delta * 100) / 100, notes };
  };

  const sites: IonizableSite[] = [];
  const hasCarboxylicCarbon = new Set<number>();

  // 预先识别 5 元含氮杂芳环（咪唑 / 吡唑）
  const fiveRings = findFiveMemberedRings(
    graph.atoms.map((a) => a.id),
    adj
  );
  const imidazoleBasicN = new Set<number>();
  const imidazoleAcidicN = new Set<number>();
  const pyrazoleBasicN = new Set<number>();
  const heteroRingN = new Set<number>();

  for (const ring of fiveRings) {
    const nIndices: number[] = [];
    ring.forEach((id, i) => {
      if (amap.get(id)?.atomic_num === 7) nIndices.push(i);
    });
    if (nIndices.length === 2) {
      const diff = Math.abs(nIndices[0] - nIndices[1]);
      const isAdjacent = diff === 1 || diff === 4; // 1,2-二氮 = 吡唑; 1,3-二氮 = 咪唑
      for (const idx of nIndices) {
        const nid = ring[idx];
        heteroRingN.add(nid);
        const nbs = adj.get(nid) ?? [];
        const hasDoubleBond = nbs.some((e) => e.order >= 1.5);
        const hasH = hasProton(nid);
        if (isAdjacent) {
          if (hasDoubleBond && !hasH) pyrazoleBasicN.add(nid);
        } else {
          if (hasDoubleBond && !hasH) imidazoleBasicN.add(nid);
          else if (hasH) imidazoleAcidicN.add(nid);
        }
      }
    }
  }

  // 1. 识别酸性羟基 (-COOH / 酚 Ar-OH / 醇 R-OH) 与巯基 (-SH)
  for (const a of graph.atoms) {
    const nbs = adj.get(a.id) ?? [];
    const hasH = hasProton(a.id);

    if (a.atomic_num === 8 && a.formal_charge === 0 && hasH) {
      const cEdge = nbs.find((e) => e.order === 1 && amap.get(e.to)?.atomic_num === 6);
      if (!cEdge) continue;
      const cNbs = adj.get(cEdge.to) ?? [];
      const carbonylO = cNbs.find((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
      if (carbonylO) {
        hasCarboxylicCarbon.add(cEdge.to);
        const arAnchor = cNbs.find((e) => {
          if (e.to === a.id || e.to === carbonylO.to) return false;
          const nb = amap.get(e.to);
          return (
            nb?.atomic_num === 6 &&
            (adj.get(nb.id) ?? []).some((x) => x.order >= 1.5 && amap.get(x.to)?.atomic_num === 6)
          );
        });
        const isBenzoic = Boolean(arAnchor);
        const nonOxNbs = cNbs.filter(
          (e) => e.to !== a.id && e.to !== carbonylO.to && amap.get(e.to)?.atomic_num !== 1
        );
        const isFormic = nonOxNbs.length === 0;
        const isPhenylacetic =
          !isBenzoic &&
          nonOxNbs.length === 1 &&
          (adj.get(nonOxNbs[0].to) ?? []).some((e) => {
            if (e.to === cEdge.to) return false;
            const nb = amap.get(e.to);
            return (
              nb?.atomic_num === 6 &&
              (adj.get(nb.id) ?? []).some((x) => x.order >= 1.5 && amap.get(x.to)?.atomic_num === 6)
            );
          });
        const basePka = isFormic ? 3.75 : isBenzoic ? 4.2 : isPhenylacetic ? 4.31 : 4.76;
        const { delta, notes } = computeElectronicShift(
          a.id,
          new Set([a.id, cEdge.to, carbonylO.to]),
          isBenzoic ? { aromaticAnchorId: arAnchor!.to, stericMode: 'benzoic' } : undefined
        );
        const pka = Math.max(0.2, Math.min(7.5, Math.round((basePka + delta) * 100) / 100));
        sites.push({
          atomId: a.id,
          kind: 'acidic',
          groupLabel: isBenzoic ? '芳香羧基 (Ar-COOH)' : '脂肪羧基 (R-COOH)',
          pka,
          basePka,
          substituentShift: delta,
          rationale: notes.length > 0 ? `基准 ${basePka}；取代基效应：${notes.join('，')}` : `基准 ${basePka}`,
        });
        continue;
      }

      const isPhenolic = cNbs.some((e) => e.order >= 1.5 && amap.get(e.to)?.atomic_num === 6);
      if (isPhenolic) {
        const basePka = 9.95;
        const { delta, notes } = computeElectronicShift(a.id, new Set([a.id, cEdge.to]), {
          stericMode: 'phenol',
        });
        // 若邻位存在羧酸根 (水杨酸型)，分子内氢键会抑制酚羟基二次电离 (+2.6 pKa)
        const dist = bfsDistances(a.id, 4);
        const orthoCarboxyl = Array.from(hasCarboxylicCarbon).some((cid) => (dist.get(cid) ?? 99) <= 3);
        const hBondShift = orthoCarboxyl ? 2.6 : 0;
        const totalShift = Math.round((delta + hBondShift) * 100) / 100;
        const pka = Math.max(4.0, Math.min(13.8, Math.round((basePka + totalShift) * 100) / 100));
        sites.push({
          atomId: a.id,
          kind: 'acidic',
          groupLabel: '酚羟基 (Ar-OH)',
          pka,
          basePka,
          substituentShift: totalShift,
          rationale:
            (orthoCarboxyl ? '邻位 -COO⁻ 分子内氢键抑制二次电离(+2.60)；' : '') +
            (notes.length > 0 ? `取代基效应：${notes.join('，')}` : `基准 ${basePka}`),
        });
        continue;
      }

      // 醇羟基
      const basePka = 15.5;
      const { delta, notes } = computeElectronicShift(a.id, new Set([a.id, cEdge.to]));
      const pka = Math.max(11.0, Math.min(17.5, Math.round((basePka + delta * 0.6) * 100) / 100));
      sites.push({
        atomId: a.id,
        kind: 'acidic',
        groupLabel: '醇羟基 (R-OH)',
        pka,
        basePka,
        substituentShift: Math.round(delta * 0.6 * 100) / 100,
        rationale: notes.length > 0 ? `基准 ${basePka}；诱导效应：${notes.join('，')}` : `基准 ${basePka}`,
      });
    } else if (a.atomic_num === 16 && a.formal_charge === 0 && hasH) {
      const basePka = 10.3;
      const { delta, notes } = computeElectronicShift(a.id, new Set([a.id]));
      const pka = Math.max(6.0, Math.min(12.0, Math.round((basePka + delta) * 100) / 100));
      sites.push({
        atomId: a.id,
        kind: 'acidic',
        groupLabel: '巯基 (-SH)',
        pka,
        basePka,
        substituentShift: delta,
        rationale: notes.length > 0 ? `基准 ${basePka}；${notes.join('，')}` : `基准 ${basePka}`,
      });
    }
  }

  // 2. 识别酸性 1,3-二羰基活性亚甲基 (-CO-CH2-CO- / β-酮酯 / 丙二酸酯)
  for (const a of graph.atoms) {
    if (a.atomic_num !== 6 || a.formal_charge !== 0 || !hasProton(a.id)) continue;
    const nbs = adj.get(a.id) ?? [];
    const carbonylNbs = nbs.filter((e) => e.order === 1 && isCarbonylCarbon(e.to));
    if (carbonylNbs.length >= 2) {
      // 区分 β-二酮 (~9.0)、β-酮酯 (~10.7)、丙二酸酯 (~13.0)
      let esterCount = 0;
      for (const cn of carbonylNbs) {
        const hasAlkoxyO = (adj.get(cn.to) ?? []).some(
          (e) => e.order === 1 && amap.get(e.to)?.atomic_num === 8
        );
        if (hasAlkoxyO) esterCount++;
      }
      const basePka = esterCount === 0 ? 9.0 : esterCount === 1 ? 10.7 : 13.0;
      const label =
        esterCount === 0
          ? '1,3-二酮活性亚甲基 (-CO-CH₂-CO-)'
          : esterCount === 1
            ? 'β-酮酯活性亚甲基'
            : '丙二酸酯活性亚甲基';
      const { delta, notes } = computeElectronicShift(
        a.id,
        new Set([a.id, ...carbonylNbs.map((e) => e.to)])
      );
      const pka = Math.max(4.5, Math.min(14.0, Math.round((basePka + delta * 0.7) * 100) / 100));
      sites.push({
        atomId: a.id,
        kind: 'acidic',
        groupLabel: label,
        pka,
        basePka,
        substituentShift: Math.round(delta * 0.7 * 100) / 100,
        rationale:
          notes.length > 0
            ? `双羰基烯醇共轭稳定，基准 ${basePka}；${notes.join('，')}`
            : `双羰基烯醇共轭稳定，基准 ${basePka}`,
      });
    }
  }

  // 3. 识别含氮位点：磺酰胺 NH (酸性)、酰亚胺 NH (酸性)、咪唑/吡唑、吡啶、苯胺、脂肪胺
  for (const a of graph.atoms) {
    if (a.atomic_num !== 7 || a.formal_charge !== 0) continue;
    const nbs = adj.get(a.id) ?? [];
    const hasH = hasProton(a.id);

    // 3a. 磺酰胺 NH (R-SO2-NH-R' / R-SO2-NH2) -> 典型酸性位点 (pKa ~ 9.8–10.8)
    const sulfonylNb = nbs.find((e) => e.order === 1 && isSulfonylSulfur(e.to));
    if (sulfonylNb) {
      if (hasH) {
        const isArylSulfonamide = (adj.get(sulfonylNb.to) ?? []).some(
          (e) =>
            amap.get(e.to)?.atomic_num === 6 &&
            (adj.get(e.to) ?? []).some((x) => x.order >= 1.5 && amap.get(x.to)?.atomic_num === 6)
        );
        const basePka = isArylSulfonamide ? 10.0 : 10.8;
        const { delta, notes } = computeElectronicShift(a.id, new Set([a.id, sulfonylNb.to]));
        const pka = Math.max(5.5, Math.min(12.2, Math.round((basePka + delta * 0.85) * 100) / 100));
        sites.push({
          atomId: a.id,
          kind: 'acidic',
          groupLabel: isArylSulfonamide ? '芳基磺酰胺 (Ar-SO₂NH-)' : '烷基磺酰胺 (R-SO₂NH-)',
          pka,
          basePka,
          substituentShift: Math.round(delta * 0.85 * 100) / 100,
          rationale:
            notes.length > 0
              ? `磺酰基强吸电子稳定氮负离子，基准 ${basePka}；${notes.join('，')}`
              : `磺酰基强吸电子稳定氮负离子，基准 ${basePka}`,
        });
      }
      continue;
    }

    // 3b. 酰亚胺 NH (-CO-NH-CO-) -> 强酸性酰胺 (pKa ~ 8.3–9.6)
    const carbonylNbs = nbs.filter((e) => e.order === 1 && isCarbonylCarbon(e.to));
    if (carbonylNbs.length >= 2) {
      if (hasH) {
        const basePka = 8.8;
        const { delta, notes } = computeElectronicShift(
          a.id,
          new Set([a.id, ...carbonylNbs.map((e) => e.to)])
        );
        const pka = Math.max(5.0, Math.min(11.0, Math.round((basePka + delta * 0.8) * 100) / 100));
        sites.push({
          atomId: a.id,
          kind: 'acidic',
          groupLabel: '酰亚胺 (-CO-NH-CO-)',
          pka,
          basePka,
          substituentShift: Math.round(delta * 0.8 * 100) / 100,
          rationale:
            notes.length > 0
              ? `双羰基离域稳定氮负离子，基准 ${basePka}；${notes.join('，')}`
              : `双羰基离域稳定氮负离子，基准 ${basePka}`,
        });
      }
      continue;
    }

    // 排除普通酰胺氮与腈氮
    if (carbonylNbs.length === 1) continue;
    if (nbs.some((e) => e.order === 3)) continue;

    // 3c. 咪唑 / 吡唑杂芳环氮
    if (imidazoleBasicN.has(a.id)) {
      const basePka = 6.95;
      const { delta, notes } = computeElectronicShift(a.id, new Set([a.id]));
      const pka = Math.max(2.0, Math.min(9.5, Math.round((basePka + delta) * 100) / 100));
      sites.push({
        atomId: a.id,
        kind: 'basic',
        groupLabel: '咪唑环碱性氮 (Imidazole BH⁺)',
        pka,
        basePka,
        substituentShift: delta,
        rationale: notes.length > 0 ? `咪唑共轭酸基准 ${basePka}；${notes.join('，')}` : `咪唑共轭酸基准 ${basePka}`,
      });
      continue;
    }
    if (imidazoleAcidicN.has(a.id)) {
      const basePka = 14.4;
      const { delta, notes } = computeElectronicShift(a.id, new Set([a.id]));
      const pka = Math.max(9.0, Math.min(15.0, Math.round((basePka + delta) * 100) / 100));
      sites.push({
        atomId: a.id,
        kind: 'acidic',
        groupLabel: '咪唑环 NH (弱酸性)',
        pka,
        basePka,
        substituentShift: delta,
        rationale: notes.length > 0 ? `基准 ${basePka}；${notes.join('，')}` : `基准 ${basePka}`,
      });
      continue;
    }
    if (pyrazoleBasicN.has(a.id)) {
      const basePka = 2.5;
      const { delta, notes } = computeElectronicShift(a.id, new Set([a.id]));
      const pka = Math.max(0.2, Math.min(5.5, Math.round((basePka + delta) * 100) / 100));
      sites.push({
        atomId: a.id,
        kind: 'basic',
        groupLabel: '吡唑环碱性氮 (Pyrazole BH⁺)',
        pka,
        basePka,
        substituentShift: delta,
        rationale: notes.length > 0 ? `吡唑共轭酸基准 ${basePka}；${notes.join('，')}` : `吡唑共轭酸基准 ${basePka}`,
      });
      continue;
    }
    if (heteroRingN.has(a.id)) continue;

    // 排除磺酰胺/磺酰二胺/磷酰胺氮 (N-SO2 / N-PO) 及肟氮 (C=N-O)
    const isSulfonOrPhosphoramideN = nbs.some((e) => {
      const nb = amap.get(e.to);
      if (!nb) return false;
      if (nb.atomic_num === 16) {
        return (adj.get(nb.id) ?? []).filter((se) => se.order >= 2 && amap.get(se.to)?.atomic_num === 8).length >= 2;
      }
      if (nb.atomic_num === 15) {
        return (adj.get(nb.id) ?? []).some((pe) => pe.order >= 2 && amap.get(pe.to)?.atomic_num === 8);
      }
      return false;
    });
    if (isSulfonOrPhosphoramideN) continue;
    const oNb = nbs.find((e) => amap.get(e.to)?.atomic_num === 8);
    if (oNb) {
      // 肟 (C=N-O) 与 O-磺酰/O-酰基羟胺 (N-O-SO2 / N-O-CO) 碱性极弱 (pKaH <= 1.5)，排除出强碱性脂肪胺
      const isOxime = nbs.some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 6);
      const isOAcylOrSulfonyl = (adj.get(oNb.to) ?? []).some((oe) => {
        if (oe.to === a.id) return false;
        const oz = amap.get(oe.to)?.atomic_num;
        return (
          (oz === 16 || oz === 15 || oz === 6) &&
          (adj.get(oe.to) ?? []).some((xe) => xe.order >= 2 && amap.get(xe.to)?.atomic_num === 8)
        );
      });
      if (isOxime || isOAcylOrSulfonyl) continue;
    }

    // 3d. 吡啶 / 苯胺 / 羟胺 / 脂肪胺
    const isPyridine = nbs.some((e) => e.order >= 1.5 && amap.get(e.to)?.atomic_num === 6);
    const anilineAnchor = !isPyridine
      ? nbs.find(
          (e) =>
            amap.get(e.to)?.atomic_num === 6 &&
            (adj.get(e.to) ?? []).some(
              (x) =>
                x.to !== a.id &&
                ((x.order >= 1.5 && (amap.get(x.to)?.atomic_num === 6 || amap.get(x.to)?.atomic_num === 7)) ||
                  (x.order === 1.5 && (amap.get(x.to)?.atomic_num === 8 || amap.get(x.to)?.atomic_num === 16)))
            )
        )
      : undefined;
    const isAniline = Boolean(anilineAnchor);
    const basePka = isPyridine ? 5.23 : isAniline ? 4.6 : oNb ? 5.5 : 10.5;
    const { delta, notes } = computeElectronicShift(
      a.id,
      new Set([a.id]),
      isAniline ? { aromaticAnchorId: anilineAnchor!.to, stericMode: 'aniline' } : undefined
    );
    const pka = Math.max(0.5, Math.min(12.5, Math.round((basePka + delta) * 100) / 100));
    sites.push({
      atomId: a.id,
      kind: 'basic',
      groupLabel: isPyridine ? '吡啶氮 (共轭酸 BH⁺)' : isAniline ? '芳胺 (Ar-NH₃⁺)' : '脂肪胺 (R-NH₃⁺)',
      pka,
      basePka,
      substituentShift: delta,
      rationale: notes.length > 0 ? `共轭酸基准 ${basePka}；${notes.join('，')}` : `共轭酸基准 ${basePka}`,
    });
  }

  // 只将生理/水相可观测区间 (0 <= pKa <= 14.5) 纳入微物种分布曲线
  const activeSites = sites.filter((s) => s.pka <= 14.5).sort((a, b) => a.pka - b.pka);
  const n = activeSites.length;
  const maxCharge = activeSites.filter((s) => s.kind === 'basic').length;

  const speciesLabels: string[] = [];
  for (let k = 0; k <= n; k++) {
    const chg = maxCharge - k;
    const chgStr = chg === 0 ? '中性分子 (0)' : chg > 0 ? `阳离子 (+${chg})` : `阴离子 (${chg})`;
    speciesLabels.push(n === 0 ? '中性分子 (0)' : `H${n - k > 0 ? n - k : ''}L · ${chgStr}`);
  }

  // 逐 pH 点计算 Henderson–Hasselbalch 精确宏常数微物种摩尔分数
  const computePoint = (ph: number): MicrospeciesPoint => {
    if (n === 0) return { ph, fractions: [1], netCharge: 0 };
    const weights: number[] = [1];
    let logAcc = 0;
    for (let k = 0; k < n; k++) {
      logAcc += ph - activeSites[k].pka;
      weights.push(Math.pow(10, Math.max(-40, Math.min(40, logAcc))));
    }
    const sum = weights.reduce((acc, w) => acc + w, 0) || 1;
    const fractions = weights.map((w) => Math.round((w / sum) * 1000) / 1000);
    let netCharge = 0;
    for (let k = 0; k <= n; k++) {
      netCharge += fractions[k] * (maxCharge - k);
    }
    return { ph, fractions, netCharge: Math.round(netCharge * 100) / 100 };
  };

  const curve: MicrospeciesPoint[] = [];
  for (let ph = 0; ph <= 14; ph += 1) {
    curve.push(computePoint(ph));
  }

  const p74 = computePoint(7.4);
  let domIdx = 0;
  for (let i = 1; i < p74.fractions.length; i++) {
    if (p74.fractions[i] > p74.fractions[domIdx]) domIdx = i;
  }

  const acidicPkas = sites.filter((s) => s.kind === 'acidic').map((s) => s.pka).sort((a, b) => a - b);
  const basicPkas = sites.filter((s) => s.kind === 'basic').map((s) => s.pka).sort((a, b) => a - b);

  // 两性离子等电点 pI 估算
  let isoelectricPoint: number | null = null;
  if (acidicPkas.length > 0 && basicPkas.length > 0) {
    isoelectricPoint = Math.round(((acidicPkas[0] + basicPkas[basicPkas.length - 1]) / 2) * 100) / 100;
  }

  return {
    sites: sites.sort((a, b) => a.pka - b.pka),
    acidicPkas,
    basicPkas,
    speciesLabels,
    curve,
    dominantAtPh74: {
      label: speciesLabels[domIdx] || '中性分子 (0)',
      fractionPct: Math.round((p74.fractions[domIdx] ?? 1) * 1000) / 10,
      netCharge: p74.netCharge,
    },
    isoelectricPoint,
  };
}

/**
 * 基于真实计算的 pKa 与官能团敏感性，给出数据驱动的碱/试剂/溶剂/温度条件推荐。
 */
export function recommendReactionConditions(rawGraph: ChemGraph): ConditionRecommendation[] {
  const graph = materializeSuperatomsForCompute(rawGraph);
  const report = predictPkaAndMicrospecies(graph);
  const recs: ConditionRecommendation[] = [];
  const hasHalide = graph.atoms.some((a) => a.atomic_num === 17 || a.atomic_num === 35 || a.atomic_num === 53);

  if (report.acidicPkas.length >= 2) {
    const pka1 = report.acidicPkas[0];
    const pka2 = report.acidicPkas[1];
    recs.push({
      goal: '选择性单去质子化（仅成一钠盐）',
      recommendedBaseOrReagent: pka1 < 4.5 ? 'NaHCO₃ (1.05 equiv)' : 'K₂CO₃ (1.1 equiv)',
      solvent: 'MeOH / H₂O 或 无水 THF',
      tempRange: '273–298 K (0–25 °C)',
      rationale: `pKa₁ = ${pka1} 与 pKa₂ = ${pka2} 相差 ${(pka2 - pka1).toFixed(1)} 个单位，弱碱可定量选择性去质子化第一位点而不触及第二位点`,
      warnings: hasHalide ? ['避免使用过量金属 Na 或高温强还原体系，防止芳环 C–X 键还原脱卤'] : [],
    });
    recs.push({
      goal: '完全双去质子化（二钠盐）',
      recommendedBaseOrReagent: 'NaH (2.1 equiv) 或 NaOH (2.1 equiv)',
      solvent: '无水 THF / DMF (配 NaH) 或 乙醇/水 (配 NaOH)',
      tempRange: '298–333 K (25–60 °C)',
      rationale: `需碱共轭酸 pKa > ${(pka2 + 2).toFixed(1)} 才能定量剥离第二酸性位点（pKa₂ = ${pka2}）`,
      warnings: hasHalide ? ['分子含芳基卤素：NaH 优于金属 Na，可避免单电子转移 (SET) 还原脱卤副反应'] : [],
    });
  } else if (report.acidicPkas.length === 1) {
    const pka1 = report.acidicPkas[0];
    recs.push({
      goal: '温和去质子化 / 成盐',
      recommendedBaseOrReagent: pka1 < 5.5 ? 'NaHCO₃ / Et₃N (1.1 equiv)' : pka1 < 11 ? 'K₂CO₃ / Cs₂CO₃ (1.2 equiv)' : 'NaH (1.2 equiv)',
      solvent: pka1 < 11 ? 'DMF / MeCN / THF' : '无水 THF',
      tempRange: '273–313 K (0–40 °C)',
      rationale: `测算酸性位点 pKa ≈ ${pka1}，所选碱的共轭酸 pKa 至少高出 2 个数量级以确保平衡右移`,
      warnings: hasHalide ? ['含卤代位点，升温超过 373 K 时需留意亲核取代或还原脱卤副反应'] : [],
    });
  }

  if (report.basicPkas.length > 0) {
    const bpka = report.basicPkas[report.basicPkas.length - 1];
    recs.push({
      goal: '游离碱游离/萃取 pH 窗口',
      recommendedBaseOrReagent: `水相调碱至 pH ≥ ${Math.min(13, Math.ceil(bpka + 2))}`,
      solvent: 'EtOAc / DCM 液液萃取',
      tempRange: '293–298 K (室温)',
      rationale: `共轭酸 pKa ≈ ${bpka}，水相 pH 高于 pKa + 2 时 >99% 以中性游离碱存在，萃取收率最高`,
      warnings: [],
    });
  }

  return recs;
}
