import { computeSummary } from '../kernel/localKernel';
import type { ChemGraph } from '../kernel/types';
import rawCatalystCatalog from './catalysts.json';

export type CatalystCategory =
  | 'transition_metal'
  | 'lewis_acid'
  | 'acid_base'
  | 'organocatalyst'
  | 'phase_transfer'
  | 'ligand_or_promotor';

export interface CatalystEntry {
  id: string;
  nameZh: string;
  nameEn: string;
  category: CatalystCategory;
  formulas: string[];
  aliases?: string[];
  smiles?: string;
}

export interface CatalystMatch {
  matched: boolean;
  entryId: string;
  nameZh: string;
  category: CatalystCategory;
  reason: string;
}

/**
 * Carbene 内置离线催化剂与催化助剂词典
 * 覆盖常见无机/过渡金属催化、路易斯酸、酸碱催化、亲核有机催化、相转移催化及经典配体。
 * 明确排除惰性溶剂（如 1,4-二氧六环 C4H8O2、THF、甲苯、氯仿、二氯甲烷、水等）。
 */
export const CATALYST_CATALOG: CatalystEntry[] =
  rawCatalystCatalog as unknown as CatalystEntry[];

const FORMULA_INDEX = new Map<string, CatalystEntry>();
for (const entry of CATALYST_CATALOG) {
  for (const f of entry.formulas) {
    FORMULA_INDEX.set(f, entry);
  }
}

/** 典型过渡金属/稀土催化中心原子序数 */
const CATALYTIC_METAL_Z = new Set<number>([
  21, // Sc
  22, // Ti
  23, // V
  24, // Cr
  25, // Mn
  26, // Fe
  27, // Co
  28, // Ni
  29, // Cu
  30, // Zn
  40, // Zr
  42, // Mo
  44, // Ru
  45, // Rh
  46, // Pd
  47, // Ag
  74, // W
  75, // Re
  76, // Os
  77, // Ir
  78, // Pt
  79, // Au
]);

/** 明确不是催化剂的常见惰性溶剂分子式（防止误判） */
const INERT_SOLVENT_FORMULAS = new Set<string>([
  'H2O',
  'C4H8O2', // 1,4-二氧六环 / 乙酸乙酯
  'C4H8O',  // THF
  'C4H10O', // 乙醚
  'C7H8',   // 甲苯
  'C6H6',   // 苯
  'C6H14',  // 正己烷
  'CHCl3',  // 氯仿
  'CH2Cl2', // 二氯甲烷
  'CCl4',   // 四氯化碳
  'C2H3N',  // 乙腈
  'C2H6OS', // DMSO
  'C3H7NO', // DMF
]);

/**
 * 判断一个物质节点/分子图是否属于已知催化剂或催化助剂。
 */
export function identifyCatalyst(input: {
  graph?: ChemGraph;
  formula?: string;
  title?: string;
}): CatalystMatch | null {
  const titleNorm = (input.title ?? '').trim().toLowerCase();
  const formula = input.formula ?? (input.graph ? computeSummary(input.graph).formula : '');

  // 1. 名称显式标注“催化剂 / catalyst / cat.”
  if (/(?:催化剂|catalyst|\bcat\.)/i.test(input.title ?? '')) {
    return {
      matched: true,
      entryId: 'explicit-catalyst',
      nameZh: input.title?.trim() || formula || '催化剂',
      category: 'ligand_or_promotor',
      reason: '卡片名称显式标注为催化剂',
    };
  }

  // 2. 惰性溶剂直接排除（如 1,4-二氧六环、THF、甲苯、氯仿等）
  if (formula && INERT_SOLVENT_FORMULAS.has(formula)) {
    return null;
  }

  // 3. 精确分子式命中内置催化剂词典
  if (formula) {
    const byFormula = FORMULA_INDEX.get(formula);
    if (byFormula) {
      // 防止 C2H4O2（乙酸）误命中甲酸甲酯等无 O-H 同分异构体
      if (byFormula.id === 'acoh' && input.graph) {
        const hasOh = input.graph.atoms.some((a) => a.atomic_num === 8 && (a.implicit_h ?? 0) > 0);
        if (!hasOh) return null;
      }
      return {
        matched: true,
        entryId: byFormula.id,
        nameZh: byFormula.nameZh,
        category: byFormula.category,
        reason: `命中内置催化剂库「${byFormula.nameZh}」`,
      };
    }
  }

  // 4. 名称/别名命中内置催化剂词典
  if (titleNorm) {
    for (const entry of CATALYST_CATALOG) {
      if (
        entry.nameZh.toLowerCase() === titleNorm ||
        entry.nameEn.toLowerCase() === titleNorm ||
        entry.aliases?.some((al) => titleNorm === al || titleNorm.includes(al))
      ) {
        return {
          matched: true,
          entryId: entry.id,
          nameZh: entry.nameZh,
          category: entry.category,
          reason: `名称命中内置催化剂库「${entry.nameZh}」`,
        };
      }
    }
  }

  // 5. 结构启发式兜底：含过渡金属催化中心（排除高价化学计量氧化剂与含碱/碱土抗衡离子的化学计量无机配合物/盐，如 KMnO4 / K2Cr2O7 / K4[Fe(CN)6] / K3[Fe(CN)6]）
  const STOICH_OXIDANT_FORMULAS = new Set(['KMnO4', 'MnO4K', 'CrO3', 'Cr2K2O7', 'Cr2Na2O7', 'K2Cr2O7', 'Na2Cr2O7']);
  const hasAlkaliOrAeCounterion = Boolean(
    input.graph?.atoms.some((a) => [3, 11, 12, 19, 20, 37, 38, 55, 56].includes(a.atomic_num))
  );
  if (
    formula &&
    !STOICH_OXIDANT_FORMULAS.has(formula) &&
    !hasAlkaliOrAeCounterion &&
    input.graph &&
    input.graph.atoms.some((a) => CATALYTIC_METAL_Z.has(a.atomic_num))
  ) {
    return {
      matched: true,
      entryId: 'transition-metal-heuristic',
      nameZh: input.title?.trim() || formula || '过渡金属催化剂',
      category: 'transition_metal',
      reason: '含过渡金属/路易斯酸催化中心',
    };
  }

  return null;
}

export type ContextualSpeciesRole =
  | 'catalyst'
  | 'ligand'
  | 'stoichiometric_oxidant'
  | 'stoichiometric_reductant'
  | 'stoichiometric_base'
  | 'stoichiometric_reactant'
  | 'substrate';

export interface ContextualRoleAssignment {
  index: number;
  role: ContextualSpeciesRole;
  entryId: string | null;
  reason: string;
}

/**
 * 上下文感知的催化剂 / 化学计量试剂角色分离器：
 * 解决同一物种在不同体系下角色二义性问题（如 MnO2 遇醇为氧化剂、遇 H2O2 为催化剂；
 * PPh3 遇叠氮/CBr4 为还原剂、配 Pd/Rh 为配体；K2CO3/Et3N 配 Pd 偶联为化学计量缚酸碱；
 * 强酸/强碱遇互补酸碱/碳酸盐/活泼金属时为化学计量反应物）。
 */
export function partitionCatalystsContextual(
  items: Array<{ graph?: ChemGraph; formula?: string; title?: string }>
): ContextualRoleAssignment[] {
  const formulas = items.map((it) => it.formula ?? (it.graph ? computeSummary(it.graph).formula : ''));
  const titles = items.map((it) => (it.title ?? '').trim().toLowerCase());

  const hasPeroxide = formulas.some((f) => f === 'H2O2' || f === 'O3');
  const hasAzideOrPolyhalide = items.some((it, i) => {
    const f = formulas[i];
    const t = titles[i];
    if (f === 'CBr4' || f === 'CI4' || f === 'NaN3' || f === 'N3Na' || /叠氮|azide|cbr4/.test(t)) return true;
    if (it.graph) {
      const nIds = new Set(it.graph.atoms.filter((a) => a.atomic_num === 7).map((a) => a.id));
      if (nIds.size >= 3) {
        const adj = new Map<number, number>();
        for (const b of it.graph.bonds) {
          if (nIds.has(b.from) && nIds.has(b.to)) {
            adj.set(b.from, (adj.get(b.from) ?? 0) + 1);
            adj.set(b.to, (adj.get(b.to) ?? 0) + 1);
          }
        }
        if ([...adj.values()].some((deg) => deg >= 2)) return true;
      }
    }
    return false;
  });

  const hasAlcoholSub = items.some((it) => {
    if (!it.graph) return false;
    const atomById = new Map(it.graph.atoms.map((a) => [a.id, a]));
    for (const a of it.graph.atoms) {
      if (a.atomic_num === 8 && (a.implicit_h ?? 0) > 0) {
        const nb = it.graph.bonds.filter((b) => b.from === a.id || b.to === a.id);
        if (nb.length === 1) {
          const otherId = nb[0].from === a.id ? nb[0].to : nb[0].from;
          const other = atomById.get(otherId);
          if (other && other.atomic_num === 6) {
            const cHasDoubleO = it.graph.bonds.some((b) => {
              if (b.order < 2 || (b.from !== other.id && b.to !== other.id)) return false;
              const o2 = atomById.get(b.from === other.id ? b.to : b.from);
              return o2?.atomic_num === 8;
            });
            if (!cHasDoubleO) return true;
          }
        }
      }
    }
    return false;
  });

  const hasTransitionMetal = items.some((it, i) => {
    const f = formulas[i];
    if (f === 'MnO2') return false;
    if (it.graph?.atoms.some((a) => CATALYTIC_METAL_Z.has(a.atomic_num))) return true;
    return /^(?:Fe|Ru|Pd|Pt|Ni|Rh|Co|Cu|Ag|Au|Ir|Os|Fe3O4|Fe2O3|V2O5|O5V2|PdCl2|Cl2Pd|FeCl3|Cl3Fe|FeBr3|Br3Fe)$/.test(f);
  });

  const hasStrongBase = formulas.some((f) =>
    ['NaOH', 'HNaO', 'KOH', 'HKO', 'LiOH', 'HLiO', 'Na2CO3', 'CNa2O3', 'K2CO3', 'CK2O3', 'NaHCO3', 'CHNaO3'].includes(f)
  );
  const hasStrongAcid = formulas.some((f) =>
    ['H2SO4', 'H2O4S', 'HCl', 'ClH', 'HBr', 'BrH', 'HNO3', 'H3PO4', 'H3O4P', 'C2HF3O2'].includes(f)
  );
  const hasWaterOrProticAcid =
    hasStrongAcid || formulas.some((f) => f === 'H2O' || f === 'OH2');
  const hasStrongOxygenDonor = formulas.some((f) => f === 'C2H6OS' || f === 'C3H7NO');
  const hasActiveMetal = formulas.some((f) => ['Na', 'K', 'Li', 'Mg', 'Zn', 'Fe', 'Al', 'Ca'].includes(f));
  const hasChlorate = formulas.some((f) =>
    ['ClKO3', 'KClO3', 'ClNaO3', 'NaClO3', 'ClKO4', 'KClO4'].includes(f)
  );

  return items.map((it, idx) => {
    const f = formulas[idx];
    const hit = identifyCatalyst({ graph: it.graph, formula: f, title: it.title });
    if (!hit) {
      return { index: idx, role: 'substrate', entryId: null, reason: '常规底物/试剂' };
    }

    if (
      ['alcl3', 'ticl4', 'sncl4', 'bf3'].includes(hit.entryId) &&
      (hasWaterOrProticAcid || hasStrongOxygenDonor)
    ) {
      return {
        index: idx,
        role: 'stoichiometric_reactant',
        entryId: hit.entryId,
        reason:
          '可水解/强亲氧路易斯酸遇强质子酸或水会化学计量酸解放出 HCl↑，遇 DMSO/DMF 会剧烈放热络合失活，不可视为反应前后不消耗的催化剂',
      };
    }

    if (hit.entryId === 'k2o_promoter' || hit.entryId === 'al2o3_promoter') {
      // 仅当体系存在过渡金属催化剂（如合成氨 Fe/Ru）且存在气体底物时作为电子/结构助剂，
      // 避免把纯固相 K2O + Al2O3 -> 2 KAlO2 误剥离为催化剂
      const hasGasSynthesisSub = formulas.some((fm) => fm === 'N2' || fm === 'H2' || fm === 'CO');
      if (hasTransitionMetal && hasGasSynthesisSub) {
        return {
          index: idx,
          role: 'ligand',
          entryId: hit.entryId,
          reason: hit.entryId === 'k2o_promoter'
            ? 'K₂O 在金属催化体系中作为电子助剂（促进 N≡N 解离吸附，不参与计量消耗）'
            : 'Al₂O₃ 在金属催化体系中作为结构助剂/载体（防止金属烧结，不参与计量消耗）',
        };
      }
      return {
        index: idx,
        role: 'substrate',
        entryId: null,
        reason: '无主金属催化气相底物，作为常规晶相无机反应物保留',
      };
    }

    if (hit.entryId === 'mno2') {
      if ((hasPeroxide || hasChlorate) && !hasAlcoholSub) {
        return {
          index: idx,
          role: 'catalyst',
          entryId: 'mno2',
          reason: hasChlorate
            ? 'MnO₂ 在氯酸盐热分解体系中作为多相催化剂（降低分解活化能，不消耗）'
            : 'MnO₂ 在过氧化物体系中作为多相分解催化剂',
        };
      }
      return {
        index: idx,
        role: 'stoichiometric_oxidant',
        entryId: 'mno2',
        reason: 'MnO₂ 保留为化学计量氧化剂（不剥离为纯催化剂）',
      };
    }

    if (hit.entryId === 'pph3') {
      if (hasAzideOrPolyhalide || hasPeroxide) {
        return {
          index: idx,
          role: 'stoichiometric_reductant',
          entryId: 'pph3',
          reason: 'PPh₃ 遇叠氮/多卤代物/过氧化物发生氧/亚胺转移（化学计量消耗）',
        };
      }
      if (hasTransitionMetal) {
        return { index: idx, role: 'ligand', entryId: 'pph3', reason: 'PPh₃ 作为过渡金属催化配体' };
      }
    }

    if (hit.category === 'acid_base') {
      const isAcid = ['h2so4', 'hcl', 'hbr', 'h3po4', 'tsoh', 'tfa', 'acoh'].includes(hit.entryId);
      const isBase = ['naoh', 'koh'].includes(hit.entryId);
      if (isAcid && (hasStrongBase || hasActiveMetal)) {
        return {
          index: idx,
          role: 'stoichiometric_reactant',
          entryId: hit.entryId,
          reason: '体系存在互补碱或活泼金属，酸保留为化学计量反应物',
        };
      }
      if (isBase && hasStrongAcid) {
        return {
          index: idx,
          role: 'stoichiometric_reactant',
          entryId: hit.entryId,
          reason: '体系存在强酸，碱保留为化学计量反应物',
        };
      }
    }

    if ((hit.entryId === 'et3n' || hit.entryId === 'pyridine') && hasTransitionMetal) {
      return {
        index: idx,
        role: 'stoichiometric_base',
        entryId: hit.entryId,
        reason: '过渡金属催化偶联体系中作为化学计量缚酸碱，保留参与原子守恒',
      };
    }

    return {
      index: idx,
      role: hit.category === 'ligand_or_promotor' ? 'ligand' : 'catalyst',
      entryId: hit.entryId,
      reason: hit.reason,
    };
  });
}

/**
 * 规范化催化剂展示名，杜绝内部枚举 ID（如 fe_cat / alcl3 / cu_cat）泄露到前端卡片或计量表。
 */
export function formatCatalystDisplayName(raw: string | undefined | null): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  const hit = CATALYST_CATALOG.find((c) => c.id.toLowerCase() === s.toLowerCase());
  if (hit) return hit.nameZh;
  return s
    .replace(/\bfe_cat\b/gi, '铁/铁盐催化剂 (FeX₃)')
    .replace(/\bcu_cat\b/gi, '铜盐催化剂 (CuX)')
    .replace(/\bag_cat\b/gi, '银盐催化剂')
    .replace(/\balcl3\b/gi, '无水三氯化铝 (AlCl₃)')
    .replace(/\bzncl2\b/gi, '氯化锌 (ZnCl₂)')
    .replace(/\bmno2\b/gi, '二氧化锰 (MnO₂)')
    .replace(/\bk2o_promoter\b/gi, '氧化钾 (电子助剂)')
    .replace(/\bal2o3_promoter\b/gi, '氧化铝 (结构助剂)');
}
