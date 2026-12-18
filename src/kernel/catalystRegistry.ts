import { computeSummary } from './localKernel';
import type { ChemGraph } from './types';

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
export const CATALYST_CATALOG: CatalystEntry[] = [
  // ===== 1. 过渡金属与金属氧化物/盐催化剂 =====
  // 注：MnO2 在 H2O2/O3 分解中为多相催化剂，但在苄醇/烯丙醇氧化中为化学计量氧化剂（由一阶段氧化规则优先消耗）
  { id: 'mno2', nameZh: '二氧化锰', nameEn: 'Manganese dioxide', category: 'transition_metal', formulas: ['MnO2'], aliases: ['mno2', '二氧化锰'] },
  { id: 'v2o5', nameZh: '五氧化二钒', nameEn: 'Vanadium pentoxide', category: 'transition_metal', formulas: ['O5V2', 'V2O5'], aliases: ['v2o5', '五氧化二钒'] },
  { id: 'pd', nameZh: '钯催化剂 (Pd/C)', nameEn: 'Palladium', category: 'transition_metal', formulas: ['Pd'], aliases: ['pd/c', 'pd', '钯碳', '钯'] },
  { id: 'pd_oac2', nameZh: '醋酸钯', nameEn: 'Palladium(II) acetate', category: 'transition_metal', formulas: ['C4H6O4Pd'], aliases: ['pd(oac)2', '醋酸钯', '乙酸钯'] },
  { id: 'pd_pph3_4', nameZh: '四(三苯基膦)钯', nameEn: 'Pd(PPh3)4', category: 'transition_metal', formulas: ['C72H60P4Pd'], aliases: ['pd(pph3)4', '四三苯基膦钯'] },
  { id: 'pdcl2', nameZh: '氯化钯', nameEn: 'Palladium(II) chloride', category: 'transition_metal', formulas: ['Cl2Pd', 'PdCl2'], aliases: ['pdcl2', '氯化钯'] },
  { id: 'pt', nameZh: '铂催化剂 (Pt/C)', nameEn: 'Platinum', category: 'transition_metal', formulas: ['Pt', 'O2Pt', 'PtO2'], aliases: ['pt/c', 'pto2', '铂', '亚当斯催化剂'] },
  { id: 'ni', nameZh: '雷尼镍', nameEn: 'Raney Nickel', category: 'transition_metal', formulas: ['Ni', 'Cl2Ni'], aliases: ['raney ni', '雷尼镍', '镍催化剂'] },
  { id: 'rh', nameZh: '铑催化剂', nameEn: 'Rhodium catalyst', category: 'transition_metal', formulas: ['Rh', 'Cl3Rh'], aliases: ['wilkinson', '铑'] },
  { id: 'ru', nameZh: '钌催化剂', nameEn: 'Ruthenium catalyst', category: 'transition_metal', formulas: ['Ru', 'Cl3Ru'], aliases: ['grubbs', '钌'] },
  { id: 'cu_cat', nameZh: '铜盐催化剂 (CuI/CuBr/CuCl)', nameEn: 'Copper halide catalyst', category: 'transition_metal', formulas: ['Cu', 'CuI', 'BrCu', 'ClCu', 'CuCl2', 'Cl2Cu', 'CuO4S', 'CuSO4'], aliases: ['cui', 'cubr', 'cucl', '碘化亚铜', '溴化亚铜', '氯化亚铜'] },
  { id: 'ag_cat', nameZh: '银盐催化剂', nameEn: 'Silver catalyst', category: 'transition_metal', formulas: ['Ag', 'AgNO3', 'Ag2O'], aliases: ['agno3', '银催化剂'] },
  { id: 'fe_cat', nameZh: '铁/铁盐催化剂', nameEn: 'Iron catalyst', category: 'transition_metal', formulas: ['Fe', 'Cl3Fe', 'FeCl3', 'Br3Fe', 'FeBr3', 'Cl2Fe', 'FeCl2', 'FeO4S', 'FeSO4'], aliases: ['fecl3', 'febr3', '三氯化铁', '三溴化铁', '铁粉'] },

  // ===== 2. 路易斯酸催化剂 =====
  { id: 'alcl3', nameZh: '无水三氯化铝', nameEn: 'Aluminum chloride', category: 'lewis_acid', formulas: ['AlCl3', 'AlBr3'], aliases: ['alcl3', '三氯化铝', '无水三氯化铝'] },
  { id: 'zncl2', nameZh: '氯化锌', nameEn: 'Zinc chloride', category: 'lewis_acid', formulas: ['Cl2Zn', 'ZnCl2', 'Br2Zn'], aliases: ['zncl2', '氯化锌'] },
  { id: 'bf3', nameZh: '三氟化硼', nameEn: 'Boron trifluoride', category: 'lewis_acid', formulas: ['BF3', 'C4H10BF3O'], aliases: ['bf3', '三氟化硼', '三氟化硼乙醚'] },
  { id: 'ticl4', nameZh: '四氯化钛', nameEn: 'Titanium tetrachloride', category: 'lewis_acid', formulas: ['Cl4Ti', 'TiCl4'], aliases: ['ticl4', '四氯化钛'] },
  { id: 'sncl4', nameZh: '四氯化锡', nameEn: 'Tin(IV) chloride', category: 'lewis_acid', formulas: ['Cl4Sn', 'SnCl4'], aliases: ['sncl4', '四氯化锡'] },
  { id: 'sc_otf3', nameZh: '三氟甲磺酸钪', nameEn: 'Scandium triflate', category: 'lewis_acid', formulas: ['C3F9O9S3Sc'], aliases: ['sc(otf)3', '三氟甲磺酸钪'] },

  // ===== 3. 酸/碱催化剂 =====
  { id: 'h2so4', nameZh: '硫酸 (酸催化)', nameEn: 'Sulfuric acid', category: 'acid_base', formulas: ['H2O4S', 'H2SO4'], aliases: ['h2so4', '硫酸', '浓硫酸'] },
  { id: 'hcl', nameZh: '盐酸/氯化氢 (酸催化)', nameEn: 'Hydrochloric acid', category: 'acid_base', formulas: ['ClH', 'HCl'], aliases: ['hcl', '盐酸', '氯化氢'] },
  { id: 'hbr', nameZh: '氢溴酸 (酸催化)', nameEn: 'Hydrobromic acid', category: 'acid_base', formulas: ['BrH', 'HBr'], aliases: ['hbr', '氢溴酸'] },
  { id: 'h3po4', nameZh: '磷酸 (酸催化)', nameEn: 'Phosphoric acid', category: 'acid_base', formulas: ['H3O4P', 'H3PO4'], aliases: ['h3po4', '磷酸'] },
  { id: 'tsoh', nameZh: '对甲苯磺酸 (TsOH)', nameEn: 'p-Toluenesulfonic acid', category: 'acid_base', formulas: ['C7H8O3S'], aliases: ['tsoh', 'ptsa', '对甲苯磺酸'] },
  { id: 'tfa', nameZh: '三氟乙酸 (TFA)', nameEn: 'Trifluoroacetic acid', category: 'acid_base', formulas: ['C2HF3O2'], aliases: ['tfa', '三氟乙酸'] },
  { id: 'acoh', nameZh: '乙酸 (弱酸催化)', nameEn: 'Acetic acid', category: 'acid_base', formulas: ['C2H4O2'], aliases: ['acoh', '乙酸', '冰醋酸'] },
  { id: 'naoh', nameZh: '氢氧化钠 (碱催化)', nameEn: 'Sodium hydroxide', category: 'acid_base', formulas: ['HNaO', 'NaOH'], aliases: ['naoh', '氢氧化钠'] },
  { id: 'koh', nameZh: '氢氧化钾 (碱催化)', nameEn: 'Potassium hydroxide', category: 'acid_base', formulas: ['HKO', 'KOH'], aliases: ['koh', '氢氧化钾'] },

  // ===== 4. 亲核/有机小分子催化剂 =====
  { id: 'dmap', nameZh: '4-二甲氨基吡啶 (DMAP)', nameEn: 'DMAP', category: 'organocatalyst', formulas: ['C7H10N2'], aliases: ['dmap', '二甲氨基吡啶'] },
  { id: 'pyridine', nameZh: '吡啶', nameEn: 'Pyridine', category: 'organocatalyst', formulas: ['C5H5N'], aliases: ['pyridine', '吡啶'] },
  { id: 'et3n', nameZh: '三乙胺', nameEn: 'Triethylamine', category: 'organocatalyst', formulas: ['C6H15N'], aliases: ['et3n', 'tea', '三乙胺'] },
  { id: 'dbu', nameZh: 'DBU', nameEn: 'DBU', category: 'organocatalyst', formulas: ['C9H16N2'], aliases: ['dbu'] },
  { id: 'dabco', nameZh: 'DABCO', nameEn: 'DABCO', category: 'organocatalyst', formulas: ['C6H12N2'], aliases: ['dabco'] },
  { id: 'proline', nameZh: 'L-脯氨酸', nameEn: 'L-Proline', category: 'organocatalyst', formulas: ['C5H9NO2'], aliases: ['proline', '脯氨酸'] },
  { id: 'imidazole', nameZh: '咪唑', nameEn: 'Imidazole', category: 'organocatalyst', formulas: ['C3H4N2'], aliases: ['imidazole', '咪唑'] },
  { id: 'tempo', nameZh: 'TEMPO', nameEn: 'TEMPO', category: 'organocatalyst', formulas: ['C9H18NO'], aliases: ['tempo'] },

  // ===== 5. 相转移/卤素/自由基引发与助剂 =====
  { id: 'ki', nameZh: '碘化钾 (催化助剂)', nameEn: 'Potassium iodide', category: 'phase_transfer', formulas: ['IK', 'KI'], aliases: ['ki', '碘化钾'] },
  { id: 'nai', nameZh: '碘化钠 (催化助剂)', nameEn: 'Sodium iodide', category: 'phase_transfer', formulas: ['INa', 'NaI'], aliases: ['nai', '碘化钠'] },
  { id: 'i2', nameZh: '碘单质 (催化)', nameEn: 'Iodine', category: 'phase_transfer', formulas: ['I2'], aliases: ['i2', '碘'] },
  { id: 'tbab', nameZh: '四丁基溴化铵 (TBAB)', nameEn: 'Tetrabutylammonium bromide', category: 'phase_transfer', formulas: ['C16H36BrN'], aliases: ['tbab', '四丁基溴化铵'] },
  { id: 'tbaf', nameZh: '四丁基氟化铵 (TBAF)', nameEn: 'Tetrabutylammonium fluoride', category: 'phase_transfer', formulas: ['C16H36FN'], aliases: ['tbaf', '四丁基氟化铵'] },
  { id: 'aibn', nameZh: '偶氮二异丁腈 (AIBN)', nameEn: 'AIBN', category: 'ligand_or_promotor', formulas: ['C8H12N4'], aliases: ['aibn', '偶氮二异丁腈'] },

  // ===== 6. 经典催化配体与电子/结构助剂 =====
  { id: 'k2o_promoter', nameZh: '氧化钾 (电子助剂)', nameEn: 'Potassium oxide promoter', category: 'ligand_or_promotor', formulas: ['K2O'], aliases: ['k2o', '氧化钾助剂'] },
  { id: 'al2o3_promoter', nameZh: '氧化铝 (结构助剂)', nameEn: 'Alumina structural promoter', category: 'ligand_or_promotor', formulas: ['Al2O3'], aliases: ['al2o3', '氧化铝载体', '氧化铝助剂'] },
  { id: 'pph3', nameZh: '三苯基膦 (PPh₃)', nameEn: 'Triphenylphosphine', category: 'ligand_or_promotor', formulas: ['C18H15P'], aliases: ['pph3', '三苯基膦'] },
  { id: 'bpy', nameZh: "2,2'-联吡啶 (bpy)", nameEn: '2,2-Bipyridine', category: 'ligand_or_promotor', formulas: ['C10H8N2'], aliases: ['bpy', '联吡啶'] },
  { id: 'phen', nameZh: '1,10-菲咯啉 (phen)', nameEn: '1,10-Phenanthroline', category: 'ligand_or_promotor', formulas: ['C12H8N2'], aliases: ['phen', '菲咯啉'] },
  { id: 'binol', nameZh: "1,1'-联萘酚 (BINOL)", nameEn: 'BINOL', category: 'ligand_or_promotor', formulas: ['C20H14O2'], aliases: ['binol', '联萘酚'] },
];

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

  // 5. 结构启发式兜底：含过渡金属催化中心（排除明显高价化学计量氧化剂如 KMnO4 / CrO3 / K2Cr2O7）
  const STOICH_OXIDANT_FORMULAS = new Set(['KMnO4', 'MnO4K', 'CrO3', 'Cr2K2O7', 'Cr2Na2O7', 'K2Cr2O7', 'Na2Cr2O7']);
  if (
    formula &&
    !STOICH_OXIDANT_FORMULAS.has(formula) &&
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
      if (hasPeroxide && !hasAlcoholSub) {
        return { index: idx, role: 'catalyst', entryId: 'mno2', reason: 'MnO₂ 在过氧化物体系中作为多相分解催化剂' };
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
