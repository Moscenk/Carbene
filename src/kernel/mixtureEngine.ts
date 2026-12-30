import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from './types';
import { computeSummary } from './localKernel';
import { classifyMixtureWasmSync, openCyclicHemiacetalWasmSync } from './chemCoreWasm';
import type { SandboxDeductionResult, SandboxReactionConditions, SandboxSolvent } from './universalReactionSandbox';

export type MixtureComponentRole =
  | 'active_reactant'
  | 'medium_solvent'
  | 'inert_carrier_or_support'
  | 'catalyst_component';

export interface MixtureComponentInfo {
  formula: string;
  role: MixtureComponentRole;
  note: string;
  graph: ChemGraph;
}

export interface MixturePreprocessReport {
  nodes: CanvasNode[];
  effectiveSolvent: SandboxSolvent;
  mixtureNotes: string[];
  extractedCatalystGraphs: ChemGraph[];
  hasBareCalciumOxide: boolean;
  isAquaRegia: boolean;
  isThermite: boolean;
  isPiranha: boolean;
  isSodaLime: boolean;
  isFehling: boolean;
  isTollens: boolean;
  isNitratingMix: boolean;
  isPdOnCarbon: boolean;
  isDryAir: boolean;
  isBromineWater: boolean;
}

const mkG = (
  id: string,
  atoms: Array<[number, number, number, number, number, number, number]>,
  bonds: Array<[number, number, number, number]>
): ChemGraph => ({
  id,
  revision: 1,
  atoms: atoms.map(([aid, z, q, lp, h, x, y]) => ({
    id: aid,
    atomic_num: z,
    formal_charge: q,
    lone_pairs: lp,
    radical_electrons: 0,
    implicit_h: h,
    pos_2d: [x, y] as [number, number],
    pos_3d: null,
  })),
  bonds: bonds.map(([bid, u, v, order]) => ({
    id: bid,
    from: u,
    to: v,
    order: order as BondEdge['order'],
    stereo: 'None' as const,
  })),
  overlays: {
  partial_charges: [],
  charge_source: 'GasteigerL1',
  fukui_nucleophilic: null,
  fukui_electrophilic: null,
  hbd_atoms: [],
  hba_atoms: [],
  diagnostics: [],
},
});

function hasAldehydeGroup(g: ChemGraph): boolean {
  const amap = new Map<number, AtomNode>(g.atoms.map((a) => [a.id, a]));
  return g.bonds.some((b) => {
    if (b.order !== 2) return false;
    const u = amap.get(b.from); const v = amap.get(b.to);
    if (!u || !v) return false;
    const c = u.atomic_num === 6 && v.atomic_num === 8 ? u : v.atomic_num === 6 && u.atomic_num === 8 ? v : null;
    if (!c) return false;
    const cBonds = g.bonds.filter((x) => x.from === c.id || x.to === c.id);
    const hasExplicitH = cBonds.some((x) => {
      const o = amap.get(x.from === c.id ? x.to : x.from);
      return o?.atomic_num === 1;
    });
    const hCount = (c.implicit_h || 0) + (hasExplicitH ? 1 : 0);
    const hasOtherHetero = cBonds.some((x) => {
      const o = amap.get(x.from === c.id ? x.to : x.from);
      return o && o.id !== (u === c ? v.id : u.id) && (o.atomic_num === 7 || o.atomic_num === 8);
    });
    return hCount >= 1 && !hasOtherHetero;
  });
}

function hasKetoneOnly(g: ChemGraph): boolean {
  if (hasAldehydeGroup(g)) return false;
  const amap = new Map<number, AtomNode>(g.atoms.map((a) => [a.id, a]));
  return g.bonds.some((b) => {
    if (b.order !== 2) return false;
    const u = amap.get(b.from); const v = amap.get(b.to);
    if (!u || !v) return false;
    const c = u.atomic_num === 6 && v.atomic_num === 8 ? u : v.atomic_num === 6 && u.atomic_num === 8 ? v : null;
    if (!c) return false;
    const cNeighbors = g.bonds
      .filter((x) => x.from === c.id || x.to === c.id)
      .map((x) => amap.get(x.from === c.id ? x.to : x.from))
      .filter((o): o is AtomNode => Boolean(o && o.atomic_num === 6));
    return cNeighbors.length === 2;
  });
}

/**
 * 预处理多组分混合物节点：主路径完全委托纯 Rust `chem-core::mixture`（WASM 单一事实来源）。
 */
export function preprocessMixtureNodes(
  rawNodes: CanvasNode[],
  cond: SandboxReactionConditions
): MixturePreprocessReport {
  const wasmRep = classifyMixtureWasmSync({
    nodes: rawNodes.map((n) => ({ title: n.title, graph: n.graph })),
    solvent: cond.solvent,
    tempK: cond.tempK,
  });
  if (wasmRep) {
    return {
      nodes: rawNodes.map((orig, i) => ({ ...orig, graph: wasmRep.graphs[i] ?? orig.graph })),
      effectiveSolvent: (wasmRep.effectiveSolvent || cond.solvent) as SandboxSolvent,
      mixtureNotes: wasmRep.mixtureNotes,
      extractedCatalystGraphs: wasmRep.extractedCatalystGraphs,
      hasBareCalciumOxide: wasmRep.hasBareCalciumOxide,
      isAquaRegia: wasmRep.isAquaRegia,
      isThermite: wasmRep.isThermite,
      isPiranha: wasmRep.isPiranha,
      isSodaLime: wasmRep.isSodaLime,
      isFehling: wasmRep.isFehling,
      isTollens: wasmRep.isTollens,
      isNitratingMix: wasmRep.isNitratingMix,
      isPdOnCarbon: wasmRep.isPdOnCarbon,
      isDryAir: wasmRep.isDryAir,
      isBromineWater: wasmRep.isBromineWater,
    };
  }
  // 极简离线回退（仅 WASM 尚未初始化时使用）
  const has = (re: RegExp) => rawNodes.some((n) => re.test(n.title));
  return {
    nodes: rawNodes,
    effectiveSolvent: has(/溴水|bromine\s*water/i) ? 'water' : cond.solvent,
    mixtureNotes: [],
    extractedCatalystGraphs: has(/钯碳|pd\/c/i) ? [mkG('cat-pd-fallback', [[1, 46, 0, 0, 0, 0, 0]], [])] : [],
    hasBareCalciumOxide: false,
    isAquaRegia: has(/王水|aqua\s*regia/i),
    isThermite: has(/铝热剂|thermite/i),
    isPiranha: has(/食人鱼|piranha/i),
    isSodaLime: has(/碱石灰|soda\s*lime/i),
    isFehling: has(/斐林|fehling/i),
    isTollens: has(/银氨|tollens/i),
    isNitratingMix: has(/硝化混酸|混酸/),
    isPdOnCarbon: has(/钯碳|pd\/c/i),
    isDryAir: has(/干燥空气|空气|dry\s*air/i),
    isBromineWater: has(/溴水|bromine\s*water/i),
  };
}

/**
 * 协同/涌现式混合物专属通道：处理无法拆成简单两两反应的经典实验室混合物。
 */
export function evaluateSynergisticMixtureReaction(
  prep: MixturePreprocessReport,
  rawNodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxDeductionResult | null {
  const noteSuffix = prep.mixtureNotes.length > 0 ? `（${prep.mixtureNotes.join('；')}）` : '';

  // 1. 王水：自发分解提示 OR 溶解 Au/Pt
  if (prep.isAquaRegia) {
    const noble = rawNodes.find((n) => {
      const f = computeSummary(n.graph).formula;
      return f === 'Au' || f === 'Pt';
    });
    const aquaNode = rawNodes.find((n) => /王水|aqua\s*regia/i.test(n.title)) ?? rawNodes[0];
    if (noble) {
      const isAu = computeSummary(noble.graph).formula === 'Au';
      const complexG = isAu
        ? mkG('mix-haucl4', [[1, 79, -1, 0, 0, 0, 0], [2, 17, 0, 3, 0, -52, 0], [3, 17, 0, 3, 0, 52, 0], [4, 17, 0, 3, 0, 0, -52], [5, 17, 0, 3, 0, 0, 52], [6, 1, 1, 0, 0, -96, -52]], [[1, 1, 2, 1], [2, 1, 3, 1], [3, 1, 4, 1], [4, 1, 5, 1]])
        : mkG('mix-h2ptcl6', [[1, 78, -2, 0, 0, 0, 0], [2, 17, 0, 3, 0, -52, 0], [3, 17, 0, 3, 0, 52, 0], [4, 17, 0, 3, 0, -34, -44], [5, 17, 0, 3, 0, 34, -44], [6, 17, 0, 3, 0, -34, 44], [7, 17, 0, 3, 0, 34, 44], [8, 1, 1, 0, 0, -88, -44], [9, 1, 1, 0, 0, 88, -44]], [[1, 1, 2, 1], [2, 1, 3, 1], [3, 1, 4, 1], [4, 1, 5, 1], [5, 1, 6, 1], [6, 1, 7, 1]]);
      const noG = mkG('mix-no', [[1, 7, 0, 1, 0, -28, 0], [2, 8, 0, 2, 0, 28, 0]], [[1, 1, 2, 2]]);
      noG.atoms[0].radical_electrons = 1;
      const h2oG = mkG('mix-h2o-ar', [[1, 8, 0, 2, 2, 0, 0]], []);
      return {
        matched: true,
        stage2Resolved: true,
        funnelStage: 'Stage 2B',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: isAu ? -148.0 : -162.0,
        deltaGDaggerKjMol: isAu ? 48.0 : 58.0,
        title: isAu ? '王水协同溶解金（Au + HNO₃ + 4 HCl → HAuCl₄ + NO↑ + 2 H₂O）' : '王水协同溶解铂（Pt + HNO₃ + 6 HCl → H₂PtCl₆ + ...）',
        summary: `硝酸负责氧化、浓盐酸提供高浓度 Cl⁻ 配体将氧化电位大幅拉低，二者协同溶解惰性贵金属 ${isAu ? 'Au' : 'Pt'}${noteSuffix}。`,
        safetyWarning: '剧毒酸雾与强放气警告：反应持续释放剧毒 NO/NO₂ 与 Cl₂/NOCl 气体，必须在通风橱内操作且严禁密封！',
        conditionsUsed: cond,
        newNodes: [
          { tempKey: 'ar_complex', title: isAu ? '氯金酸 (HAuCl₄)' : '氯铂酸 (H₂PtCl₆)', graph: complexG, notes: '王水配位氧化产物' },
          { tempKey: 'ar_no', title: '一氧化氮 (NO)', graph: noG, spinLabel: '副产物 · 气体', notes: '硝酸还原气体' },
          { tempKey: 'ar_h2o', title: '水 (H₂O)', graph: h2oG, spinLabel: '副产物', notes: '氧化还原副产物' },
        ],
        newEdges: [{
          reactantRefs: [`existing:${noble.id}`, `existing:${aquaNode.id}`],
          productRefs: ['new:ar_complex', 'new:ar_no', 'new:ar_h2o'],
          reagentsText: '王水协同氧化配位',
          stepLabel: isAu ? '王水溶金' : '王水溶铂',
          yieldPercent: 95,
          arrowKind: 'forward',
        }],
      };
    }
    if (rawNodes.length === 1) {
      return {
        matched: false,
        title: '王水自发分解风险（HNO₃ + 3 HCl → NOCl↑ + Cl₂↑ + 2 H₂O）',
        summary: '王水现配现用，静置时会持续分解释放亚硝酰氯（NOCl）与氯气（Cl₂）；严禁密闭储存以防超压炸瓶。',
        safetyWarning: '高危：持续产气炸瓶与剧毒气体泄漏风险，请置于通风橱敞口/泄压容器内。',
        conditionsUsed: cond,
        stage1Blocked: true,
        newNodes: [],
        newEdges: [],
      };
    }
  }

  // 2. 铝热剂：低温稳定 vs ≥900 K 点燃剧烈置换
  if (prep.isThermite) {
    const reactRefs = rawNodes.map((n) => `existing:${n.id}`);
    if (cond.tempK < 900) {
      return {
        matched: false,
        title: '铝热剂常温动力学稳定（需高温引燃 ≥ 900 K）',
        summary: `Fe₂O₃ + 2 Al 热力学放热极强（ΔH° ≈ -852 kJ/mol），但受 Al 表面致密 Al₂O₃ 钝化膜阻隔，当前 ${(cond.tempK - 273.15).toFixed(0)} °C 下不自发反应；需提高温度至 ≥ 900 K（如镁条引燃）。`,
        conditionsUsed: cond,
        stage1Blocked: true,
        newNodes: [],
        newEdges: [],
      };
    }
    const feG = mkG('th-fe', [[1, 26, 0, 0, 0, 0, 0]], []);
    const al2o3G = mkG('th-al2o3', [[1, 13, 3, 0, 0, -56, -24], [2, 13, 3, 0, 0, 56, -24], [3, 8, -2, 4, 0, 0, 26], [4, 8, -2, 4, 0, -96, 26], [5, 8, -2, 4, 0, 96, 26]], []);
    return {
      matched: true,
      stage2Resolved: true,
      funnelStage: 'Stage 2B',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -842.0,
      deltaGDaggerKjMol: 145.0,
      title: '铝热反应（Fe₂O₃ + 2 Al ─[Δ]→ 2 Fe + Al₂O₃）',
      summary: '高温引燃突破 Al₂O₃ 钝化势垒，发生剧烈放热固相氧化还原反应，熔融铁液温度可达 2500 °C 以上。',
      safetyWarning: '极端高温危险：严禁用水扑灭（会剧烈分解水产生 H₂ 爆炸），需准备干沙灭火与防护屏。',
      conditionsUsed: cond,
      newNodes: [
        { tempKey: 'th_fe', title: '铁 (Fe)', graph: feG, notes: '高温熔融单质铁' },
        { tempKey: 'th_al2o3', title: '氧化铝 (Al₂O₃)', graph: al2o3G, spinLabel: '副产物 · 熔渣', notes: '铝热反应炉渣' },
      ],
      newEdges: [{
        reactantRefs: reactRefs,
        productRefs: ['new:th_fe', 'new:th_al2o3'],
        reagentsText: '高温引燃 (≥900 K)',
        stepLabel: '铝热反应',
        yieldPercent: 95,
        arrowKind: 'forward',
      }],
    };
  }

  // 3. 食人鱼洗液 + 丙酮/醇/有机物：强爆燃警告（拦截虚假加成）
  if (prep.isPiranha && rawNodes.some((n) => !/食人鱼|piranha/i.test(n.title) && n.graph.atoms.some((a) => a.atomic_num === 6))) {
    return {
      matched: false,
      title: '极高危警告：食人鱼洗液禁止接触有机物/丙酮',
      summary: 'H₂SO₄ + H₂O₂ 强氧化混液与丙酮、醇类等有机物混合会剧烈放热喷溅，甚至生成极敏感爆炸性有机过氧化物（如 TATP）。已拦截常规加合推演。',
      safetyWarning: '极高危爆炸与强腐蚀风险：严禁将食人鱼洗液倒入有机废液或与丙酮混放！',
      conditionsUsed: cond,
      stage1Blocked: true,
      newNodes: [],
      newEdges: [],
    };
  }

  // 4. 斐林试剂 / 银氨溶液：选择性氧化醛基（含环状半缩醛如 D-葡萄糖开环），酮类阴性对照
  if (prep.isFehling || prep.isTollens) {
    const effCond: SandboxReactionConditions = cond.solvent === 'neat' ? { ...cond, solvent: 'water' } : cond;
    const organic = rawNodes.find((n) => !/斐林|fehling|银氨|tollens/i.test(n.title));
    if (organic) {
      if (hasKetoneOnly(organic.graph)) {
        return { matched: false, title: `${prep.isFehling ? '斐林试剂' : '银氨溶液'}对酮类不反应（鉴别阴性）`, summary: `「${organic.title}」仅含酮羰基且无活泼醛基氢，不能被弱氧化性的 ${prep.isFehling ? 'Cu²⁺/酒石酸根' : '[Ag(NH₃)₂]⁺'} 氧化。`, conditionsUsed: effCond, stage1Blocked: true, newNodes: [], newEdges: [] };
      }
      const openedG = !hasAldehydeGroup(organic.graph) ? openCyclicHemiacetalWasmSync(organic.graph) : null;
      const activeG = hasAldehydeGroup(organic.graph) ? organic.graph : (openedG && hasAldehydeGroup(openedG) ? openedG : null);
      if (activeG) {
        const reagentNode = rawNodes.find((n) => n.id !== organic.id) ?? organic;
        const acidG: ChemGraph = JSON.parse(JSON.stringify(activeG));
        const nextAid = Math.max(0, ...acidG.atoms.map((a) => a.id)) + 1;
        const nextBid = Math.max(0, ...acidG.bonds.map((b) => b.id)) + 1;
        const cAtom = acidG.atoms.find((a) => a.atomic_num === 6 && acidG.bonds.some((b) => b.order === 2 && (b.from === a.id || b.to === a.id) && acidG.atoms.some((o) => o.id === (b.from === a.id ? b.to : b.from) && o.atomic_num === 8)) && (a.implicit_h || 0) >= 1);
        if (cAtom) {
          cAtom.implicit_h = Math.max(0, (cAtom.implicit_h || 1) - 1);
          acidG.atoms.push({ id: nextAid, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [cAtom.pos_2d[0] + 44, cAtom.pos_2d[1] + 24], pos_3d: null });
          acidG.bonds.push({ id: nextBid, from: cAtom.id, to: nextAid, order: 1, stereo: 'None' });
          if (prep.isTollens) acidG.atoms.push({ id: nextAid + 1, atomic_num: 7, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 4, pos_2d: [cAtom.pos_2d[0] + 92, cAtom.pos_2d[1] + 24], pos_3d: null });
        }
        const coolNote = effCond.tempK < 318.15 ? ' 常温反应较慢，标准银镜/斐林实验需 60–80 °C 水浴加热以获得均匀银镜/Cu₂O 沉淀。' : '';
        const openNote = openedG ? '（水相平衡下环状半缩醛可逆开环暴露 -CHO）' : '';
        const acidTitle = openedG && /葡萄糖|glucose/i.test(organic.title) ? (prep.isTollens ? 'D-葡萄糖酸铵' : 'D-葡萄糖酸根') : `${organic.title.replace(/\s*\(.*\)$/, '')}${prep.isTollens ? '酸铵' : '酸根'}`;
        if (prep.isTollens) {
          const rWater = reagentNode.graph.atoms.filter((a) => a.atomic_num === 8 && (a.formal_charge || 0) === 0 && (a.implicit_h || 0) === 2 && !reagentNode.graph.bonds.some((b) => b.from === a.id || b.to === a.id)).length;
          return {
            matched: true, stage2Resolved: true, funnelStage: 'Stage 2B', reactionClass: 'inorganic_redox_fast', deltaGKjMol: -92.0, deltaGDaggerKjMol: 62.0,
            title: '银镜反应（R-CHO + 2[Ag(NH₃)₂]OH → R-COONH₄ + 2Ag↓ + 3NH₃↑ + H₂O）',
            summary: `银氨配离子选择性氧化醛基${openNote}生成羧酸铵并析出光亮银镜 (Ag↓)。${coolNote}`,
            safetyWarning: '银氨溶液使用后须及时酸化销毁，严禁久置干涸以防生成爆炸性雷酸银/氮化银！',
            conditionsUsed: effCond,
            newNodes: [
              { tempKey: 'ald_acid', title: acidTitle, graph: acidG, notes: openedG ? '半缩醛开环后醛基氧化产物' : '醛基氧化产物' },
              { tempKey: 'ald_ppt', title: '单质银', graph: mkG('tol-ag', [[1, 47, 0, 0, 0, 0, 0]], []), spinLabel: '银镜沉淀', notes: '鉴别特征产物 (Ag↓)' },
              { tempKey: 'ald_nh3', title: '氨', graph: mkG('tol-nh3', [[1, 7, 0, 1, 3, 0, 0]], []), notes: '银氨还原副产物 (NH₃↑)' },
              { tempKey: 'ald_h2o', title: '水', graph: mkG('tol-h2o', [[1, 8, 0, 2, 2, 0, 0]], []), notes: '氧化还原副产物 (H₂O)' },
            ],
            newEdges: [{ reactantRefs: [`existing:${organic.id}`, `existing:${reagentNode.id}`], reactantCoeffs: [1, 2], productRefs: ['new:ald_acid', 'new:ald_ppt', 'new:ald_nh3', 'new:ald_h2o'], productCoeffs: [1, 2, 3, 1 + 2 * rWater], reagentsText: '水浴加热 (银氨)', stepLabel: '银镜反应', yieldPercent: 92, arrowKind: 'forward' }],
          };
        }
        return {
          matched: true, stage2Resolved: true, funnelStage: 'Stage 2B', reactionClass: 'inorganic_redox_fast', deltaGKjMol: -78.0, deltaGDaggerKjMol: 62.0,
          title: '斐林试剂鉴别氧化（R-CHO → R-COO⁻ + Cu₂O↓）',
          summary: `弱氧化性 Cu²⁺/酒石酸根选择性氧化醛基${openNote}生成羧酸盐并析出砖红色氧化亚铜沉淀 (Cu₂O↓)。${coolNote}`,
          conditionsUsed: effCond,
          newNodes: [
            { tempKey: 'ald_acid', title: acidTitle, graph: acidG, notes: '醛基氧化产物' },
            { tempKey: 'ald_ppt', title: '氧化亚铜', graph: mkG('feh-cu2o', [[1, 29, 1, 0, 0, -48, 0], [2, 8, -2, 4, 0, 0, 0], [3, 29, 1, 0, 0, 48, 0]], []), spinLabel: '砖红色沉淀', notes: '鉴别特征产物 (Cu₂O↓)' },
          ],
          newEdges: [{ reactantRefs: [`existing:${organic.id}`, `existing:${reagentNode.id}`], productRefs: ['new:ald_acid', 'new:ald_ppt'], reagentsText: '水浴加热 (斐林)', stepLabel: '斐林鉴别', yieldPercent: 92, arrowKind: 'forward' }],
        };
      }
    }
  }

  // 5. 碱石灰吸收酸性气体（CO₂ / SO₂ / HCl），并彻底避开裸 [Ca+2].[O-2] 误算热力学
  if (prep.isSodaLime) {
    const acidGas = rawNodes.find((n) => {
      const f = computeSummary(n.graph).formula;
      return f === 'CO2' || f === 'O2S' || f === 'ClH' || f === 'HCl';
    });
    const sodaNode = rawNodes.find((n) => /碱石灰|soda\s*lime/i.test(n.title));
    if (acidGas && sodaNode) {
      const f = computeSummary(acidGas.graph).formula;
      const isCo2 = f === 'CO2';
      const isSo2 = f === 'O2S';
      const saltG = isCo2
        ? mkG('sl-na2co3', [[1, 11, 1, 0, 0, -84, -24], [2, 11, 1, 0, 0, 84, -24], [3, 6, 0, 0, 0, 0, 0], [4, 8, 0, 2, 0, 0, -48], [5, 8, -1, 3, 0, -42, 24], [6, 8, -1, 3, 0, 42, 24]], [[1, 3, 4, 2], [2, 3, 5, 1], [3, 3, 6, 1]])
        : isSo2
          ? mkG('sl-na2so3', [[1, 11, 1, 0, 0, -84, -24], [2, 11, 1, 0, 0, 84, -24], [3, 16, 0, 1, 0, 0, 0], [4, 8, 0, 2, 0, 0, -48], [5, 8, -1, 3, 0, -42, 24], [6, 8, -1, 3, 0, 42, 24]], [[1, 3, 4, 2], [2, 3, 5, 1], [3, 3, 6, 1]])
          : mkG('sl-nacl', [[1, 11, 1, 0, 0, -36, 0], [2, 17, -1, 4, 0, 36, 0]], []);
      const h2oG = mkG('sl-h2o', [[1, 8, 0, 2, 2, 0, 0]], []);
      const saltTitle = isCo2 ? '碳酸钠 (Na₂CO₃)' : isSo2 ? '亚硫酸钠 (Na₂SO₃)' : '氯化钠 (NaCl)';
      return {
        matched: true,
        stage2Resolved: true,
        funnelStage: 'Stage 2A',
        reactionClass: 'acid_base',
        deltaGKjMol: isCo2 ? -132.0 : isSo2 ? -145.0 : -112.0,
        deltaGDaggerKjMol: 24.0,
        title: `碱石灰吸收酸性气体（${acidGas.title} → ${saltTitle} + H₂O）`,
        summary: `碱石灰中活性 NaOH 迅速中和吸收 ${acidGas.title} 生成 ${saltTitle}，CaO 协同吸湿防潮${noteSuffix}。`,
        conditionsUsed: cond,
        newNodes: [
          { tempKey: 'sl_salt', title: saltTitle, graph: saltG, notes: '碱石灰吸收产物' },
          { tempKey: 'sl_h2o', title: '水 (H₂O)', graph: h2oG, spinLabel: '副产物', notes: '中和副产物（由 CaO 吸收）' },
        ],
        newEdges: [{
          reactantRefs: [`existing:${acidGas.id}`, `existing:${sodaNode.id}`],
          productRefs: ['new:sl_salt', 'new:sl_h2o'],
          reagentsText: '碱石灰固气吸收',
          stepLabel: '酸碱吸收',
          yieldPercent: 98,
          arrowKind: 'forward',
        }],
      };
    }
  }

  return null;
}
