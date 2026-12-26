import { computeSummary } from './localKernel';
import type { CanvasDocument } from './types';

export interface StepGreenMetrics {
  edgeId: string;
  stepIndex: number;
  atomEconomyPct: number;
  rmePct: number;
  pmi: number;
  eFactor: number;
  yieldPct: number;
}

export interface RouteGreenMetrics {
  stepCount: number;
  /** 画布上相互独立的反应链路数量（>1 时仅统计当前聚焦链路，避免跨无关反应强行串联） */
  independentRouteCount: number;
  overallYieldPct: number;
  atomEconomyPct: number;
  rmePct: number;
  pmi: number;
  eFactor: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  hazardPenalties: string[];
  steps: StepGreenMetrics[];
  summaryNote: string;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** 将画布边按真实“上游产物 → 下游反应物”链路划分为互不干扰的连通分量 */
function partitionConnectedEdgeRoutes(doc: CanvasDocument): CanvasDocument['edges'][] {
  const edges = doc.edges;
  if (edges.length <= 1) return edges.length === 1 ? [[edges[0]]] : [];

  const n = edges.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    const pSet = new Set(edges[i].products.map((p) => p.node_id));
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      if (edges[j].reactants.some((r) => pSet.has(r.node_id))) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }

  const visited = new Array<boolean>(n).fill(false);
  const routes: CanvasDocument['edges'][] = [];
  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    const compIdx: number[] = [];
    const queue = [i];
    visited[i] = true;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      compIdx.push(cur);
      for (const nb of adj[cur]) {
        if (!visited[nb]) {
          visited[nb] = true;
          queue.push(nb);
        }
      }
    }
    compIdx.sort((a, b) => a - b);
    routes.push(compIdx.map((idx) => edges[idx]));
  }
  return routes;
}

function detectRouteHazardPenalties(
  edges: CanvasDocument['edges'],
  nodeMap: Map<string, CanvasDocument['nodes'][number]>,
  formulaMap: Map<string, string>
): string[] {
  const penalties = new Set<string>();
  const inspectNode = (nodeId: string) => {
    const node = nodeMap.get(nodeId);
    const f = formulaMap.get(nodeId) ?? '';
    const t = (node?.title ?? '').toLowerCase();
    if (f === 'Br2' || f === 'Cl2' || f === 'F2' || /液溴|氯气|氟气|bromine|chlorine/.test(t)) {
      penalties.add('强腐蚀/剧毒卤素单质 (Br₂/Cl₂)');
    }
    if (f === 'BrH' || f === 'HBr' || f === 'ClH' || f === 'HCl' || f === 'FH' || f === 'HF' || /溴化氢|氯化氢|氟化氢/.test(t)) {
      penalties.add('强腐蚀性酸性尾气 (HBr/HCl/HF)');
    }
    if (
      f === 'AlH4Li' ||
      f === 'HNa' ||
      f === 'C8H19Al' ||
      /dibal|氢化铝锂|氢化钠|二异丁基氢化铝|lialh4|nah\b/.test(t)
    ) {
      penalties.add('易燃/自燃遇水剧烈放热氢化物');
    }
    if (f === 'N3Na' || f === 'KN3' || f === 'HN3' || f === 'HCN' || f === 'CHN' || f === 'CNNa' || f === 'CKN' || f === 'COS' || f === 'CCl2O' || /叠氮|氰化|光气|氧硫化碳|氢叠氮/.test(t)) {
      penalties.add('剧毒/易爆气体或试剂 (HN₃/HCN/COS/叠氮/氰化物)');
    }
    if (f === 'ClHO4' || f === 'HClO4' || /高氯酸|过氯酸/.test(t)) {
      penalties.add('强氧化性爆炸风险酸 (HClO₄)');
    }
    if (f === 'O2S' || f === 'SO2' || /二氧化硫/.test(t)) {
      penalties.add('有毒刺激性尾气 (SO₂)');
    }
    if (
      /^(?:FeCl3|Cl3Fe|FeBr3|Br3Fe|AlCl3|Cl3Al|AlBr3|Br3Al|CrO3|KMnO4|MnO4K)$/.test(f) ||
      /三氯化铁|三溴化铁|三氯化铝|高锰酸钾|铬酸|重铬酸/.test(t)
    ) {
      penalties.add('路易斯酸/金属盐废液处理负担');
    }
  };

  for (const edge of edges) {
    for (const r of edge.reactants) inspectNode(r.node_id);
    for (const p of edge.products) inspectNode(p.node_id);
    for (const c of edge.catalysts ?? []) inspectNode(c.node_id);
  }
  const allFormulas = new Set([...formulaMap.values()]);
  if ((allFormulas.has('CKNS') || allFormulas.has('CNNaS')) && (allFormulas.has('H2O4S') || allFormulas.has('H2SO4'))) {
    penalties.add('硫氰酸盐+浓硫酸放热分解风险 (COS↑/HCN↑/SO₂↑)');
  }
  if (allFormulas.has('C2H6OS') && (allFormulas.has('H2O4S') || allFormulas.has('H2SO4'))) {
    penalties.add('DMSO+浓硫酸高温 Pummerer 失控分解风险');
  }
  return [...penalties];
}

/**
 * 实时全路线绿色化学与工艺评估仪：
 * - 自动按真实上下游链路划分连通分量，禁止把画布上互不相连的反应强行串联算总收率/AE
 * - 结合原子经济性 (AE)、RME、PMI、E-因子与试剂危险性/尾气废液扣分给出真实绿色评级
 */
export function evaluateRouteGreenMetrics(
  doc: CanvasDocument,
  focusEdgeId?: string | null
): RouteGreenMetrics | null {
  if (doc.edges.length === 0) return null;

  const routes = partitionConnectedEdgeRoutes(doc);
  const activeEdges =
    (focusEdgeId ? routes.find((r) => r.some((e) => e.id === focusEdgeId)) : undefined) ??
    routes[0] ??
    doc.edges;

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const mwMap = new Map<string, number>();
  const formulaMap = new Map<string, string>();
  for (const n of doc.nodes) {
    const sum = computeSummary(n.graph);
    mwMap.set(n.id, Math.max(1, sum.mol_weight));
    formulaMap.set(n.id, sum.formula);
  }

  const producedIds = new Set(activeEdges.flatMap((e) => e.products.map((p) => p.node_id)));
  const consumedIds = new Set(activeEdges.flatMap((e) => e.reactants.map((r) => r.node_id)));

  const steps: StepGreenMetrics[] = [];
  let overallYield = 1.0;

  let totalExternalInputMass = 0;
  let totalFinalProductMass = 0;
  let totalExternalStoichMw = 0;
  let totalFinalStoichMw = 0;

  activeEdges.forEach((edge, idx) => {
    const rStoichMw = edge.reactants.reduce(
      (s, r) => s + (mwMap.get(r.node_id) ?? 100) * Math.max(0.01, r.coeff),
      0
    );
    const mainProd = edge.products[0];
    const pStoichMw = mainProd
      ? (mwMap.get(mainProd.node_id) ?? 100) * Math.max(0.01, mainProd.coeff)
      : 0;
    const ae = rStoichMw > 0 ? Math.min(100, (pStoichMw / rStoichMw) * 100) : 0;

    const rMass = edge.reactants.reduce((s, r) => s + (r.mass_g ?? 0), 0);
    const pMass = mainProd?.mass_g ?? 0;
    const rme = rMass > 0 ? Math.min(100, (pMass / rMass) * 100) : 0;
    const pmi = pMass > 0 ? rMass / pMass : 0;
    const eFactor = Math.max(0, pmi - 1);

    overallYield *= Math.max(0, Math.min(100, edge.yield_percent)) / 100;

    for (const r of edge.reactants) {
      if (!producedIds.has(r.node_id)) {
        totalExternalInputMass += r.mass_g ?? 0;
        totalExternalStoichMw += (mwMap.get(r.node_id) ?? 100) * Math.max(0.01, r.coeff);
      }
    }
    for (const p of edge.products) {
      if (!consumedIds.has(p.node_id) && p.node_id === mainProd?.node_id) {
        totalFinalProductMass += p.mass_g ?? 0;
        totalFinalStoichMw += (mwMap.get(p.node_id) ?? 100) * Math.max(0.01, p.coeff);
      }
    }

    steps.push({
      edgeId: edge.id,
      stepIndex: idx + 1,
      atomEconomyPct: round1(ae),
      rmePct: round1(rme),
      pmi: round2(pmi),
      eFactor: round2(eFactor),
      yieldPct: edge.yield_percent,
    });
  });

  if (totalFinalProductMass <= 0) {
    const lastMain = activeEdges[activeEdges.length - 1]?.products[0];
    totalFinalProductMass = lastMain?.mass_g ?? 0;
    totalFinalStoichMw = lastMain
      ? (mwMap.get(lastMain.node_id) ?? 100) * Math.max(0.01, lastMain.coeff)
      : 0;
  }

  const routeAe =
    totalExternalStoichMw > 0
      ? Math.min(100, (totalFinalStoichMw / totalExternalStoichMw) * 100)
      : steps[0]?.atomEconomyPct ?? 0;
  const routeRme =
    totalExternalInputMass > 0
      ? Math.min(100, (totalFinalProductMass / totalExternalInputMass) * 100)
      : steps[0]?.rmePct ?? 0;
  const routePmi =
    totalFinalProductMass > 0 ? totalExternalInputMass / totalFinalProductMass : steps[0]?.pmi ?? 1;
  const routeEFactor = Math.max(0, routePmi - 1);
  const overallYieldPct = round1(overallYield * 100);

  const hazardPenalties = detectRouteHazardPenalties(activeEdges, nodeMap, formulaMap);
  const gradeOrder: Array<'A+' | 'A' | 'B' | 'C' | 'D'> = ['A+', 'A', 'B', 'C', 'D'];
  let gradeIdx = 3; // C
  if (routeAe >= 80 && routeRme >= 65 && routeEFactor <= 1.2) gradeIdx = 0; // A+
  else if (routeAe >= 65 && routeRme >= 45 && routeEFactor <= 3.0) gradeIdx = 1; // A
  else if (routeAe >= 45 && routeRme >= 25) gradeIdx = 2; // B

  // 危险性与废液扣分封顶：任何强腐蚀/剧毒/自燃/酸雾/金属盐废液均禁止评为 A+
  if (hazardPenalties.length === 1) {
    gradeIdx = Math.max(gradeIdx, 2); // 最高 B
  } else if (hazardPenalties.length === 2) {
    gradeIdx = Math.max(gradeIdx, 3); // 最高 C
  } else if (hazardPenalties.length >= 3) {
    gradeIdx = Math.max(gradeIdx, 4); // 最高 D
  }
  const grade = gradeOrder[Math.min(gradeOrder.length - 1, gradeIdx)];

  const baseNote =
    grade === 'A+'
      ? '高原子经济性、低废料排放且无显著高危试剂，接近理想绿色工艺'
      : grade === 'A'
        ? '绿色指标优良，收率与质量效率均衡'
        : grade === 'B'
          ? '存在一定副产物、过量投料或中等危险性试剂，可进一步优化工艺'
          : 'E-因子偏高或涉及强腐蚀/剧毒/酸雾/废液风险，需重点关注安全与尾气处理';
  const hazardSuffix =
    hazardPenalties.length > 0 ? `；扣分项：${hazardPenalties.join('、')}` : '';
  const routeScopeSuffix =
    routes.length > 1
      ? `；画布含 ${routes.length} 条独立反应，当前仅统计聚焦链路（${activeEdges.length} 步）`
      : '';
  const summaryNote = `${baseNote}${hazardSuffix}${routeScopeSuffix}（注：PMI/E-因子仅计入计量反应物，暂未计入催化剂、溶剂与后处理废液）`;

  return {
    stepCount: activeEdges.length,
    independentRouteCount: routes.length,
    overallYieldPct,
    atomEconomyPct: round1(routeAe),
    rmePct: round1(routeRme),
    pmi: round2(routePmi),
    eFactor: round2(routeEFactor),
    grade,
    hazardPenalties,
    steps,
    summaryNote,
  };
}

// ============================================================
// v0.8.0: 实验室工艺操作卡片 (Lab SOP Card) 自动生成器
// ============================================================

export interface ReactionSopCard {
  chargingOrder: string;
  tempAtmosphere: string;
  quenchAndScrubber: string;
  ehsAlerts: string[];
}

export function buildReactionSopCard(
  doc: CanvasDocument,
  focusEdgeId?: string | null,
  conditions?: { tempK?: number; pressureBar?: number; solvent?: string }
): ReactionSopCard | null {
  if (doc.edges.length === 0) return null;
  const routes = partitionConnectedEdgeRoutes(doc);
  const activeEdges =
    (focusEdgeId ? routes.find((r) => r.some((e) => e.id === focusEdgeId)) : undefined) ??
    routes[0] ??
    doc.edges;

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const formulaSet = new Set<string>();
  const titleTextParts: string[] = [];
  for (const e of activeEdges) {
    for (const item of [...e.reactants, ...e.products, ...(e.catalysts ?? [])]) {
      const n = nodeMap.get(item.node_id);
      if (!n) continue;
      formulaSet.add(computeSummary(n.graph).formula);
      titleTextParts.push(n.title);
    }
  }
  const allTitles = titleTextParts.join(' ').toLowerCase();
  const tempK = conditions?.tempK ?? 298.15;
  const pressureBar = conditions?.pressureBar ?? 1.0;
  const solvent = (conditions?.solvent ?? 'neat').toLowerCase();

  const hasBr2 = formulaSet.has('Br2') || /液溴|溴素|bromine/.test(allTitles);
  const hasCl2 = formulaSet.has('Cl2') || /氯气|chlorine/.test(allTitles);
  const hasAcidGas =
    formulaSet.has('BrH') || formulaSet.has('HBr') || formulaSet.has('ClH') || formulaSet.has('HCl') || hasBr2 || hasCl2;
  const hasHydride =
    formulaSet.has('AlH4Li') || formulaSet.has('HNa') || formulaSet.has('C8H19Al') || /dibal|氢化铝锂|氢化钠|二异丁基氢化铝/.test(allTitles);
  const hasAzideOrCyanide =
    formulaSet.has('N3Na') || formulaSet.has('HN3') || formulaSet.has('HCN') || formulaSet.has('CHN') || formulaSet.has('CKNS') || /叠氮|氰化|硫氰酸/.test(allTitles);
  const hasStrongAcid = formulaSet.has('H2O4S') || formulaSet.has('H2SO4') || formulaSet.has('HNO3') || formulaSet.has('ClHO4');
  const hasPeroxide = formulaSet.has('H2O2') || /过氧化氢|双氧水|过氧/.test(allTitles);

  let chargingOrder = '先加入主底物与反应溶剂（若有催化剂按 1–10 mol% cat. 加入），搅拌均匀后再分批/缓慢滴加第二反应物。';
  if (hasBr2) {
    chargingOrder =
      '反应瓶先加底物（过量芳烃或 DCM 稀释）与催化量 FeBr₃/铁屑 (5 mol% cat.)，恒压滴液漏斗缓慢滴加液溴（抑制放热冲料与二溴代副产物）。';
  } else if (hasHydride) {
    chargingOrder =
      '无水无氧 Schlenk 瓶内先置入干燥溶剂（THF/甲苯）与强氢化物，冰浴/低温下缓慢滴加底物溶液；严禁反向将氢化物一次性投入质子试剂。';
  } else if (hasStrongAcid && solvent === 'water') {
    chargingOrder = '遵循“酸入水、慢滴加、强搅拌”原则，严禁将水直接倒入浓硫酸/高氯酸中。';
  } else if (hasPeroxide) {
    chargingOrder = '先置入催化剂或底物悬浮液，控速滴加过氧化氢溶液，随时监测气泡与温升防止爆沸。';
  }

  let tempAtmosphere =
    pressureBar > 2
      ? `需高压釜/耐压反应器（目标 ${pressureBar} bar · ${Math.round(tempK)} K），升温前用惰性气体置换并检漏。`
      : tempK >= 350
        ? `配置回流冷凝管与油浴控温（目标 ${Math.round(tempK)} K / ${Math.round(tempK - 273.15)} °C），避免局部过热。`
        : `常规室温或水浴控温（${Math.round(tempK)} K / ${Math.round(tempK - 273.15)} °C），保持良好机械/磁力搅拌。`;
  if (hasHydride) {
    tempAtmosphere = '必须全程 N₂ / Ar 惰性气氛保护，推荐 0 °C 冰浴或 -78 °C 干冰-丙酮浴控温，严禁接触水汽与明火。';
  } else if (hasBr2 || hasCl2) {
    tempAtmosphere = '避光操作（防自由基侧链卤代），0–25 °C 水浴/冰水浴控温，全程在通风橱内密闭导气。';
  }

  let quenchAndScrubber = '反应结束后先冷却至室温，按常规分液/过滤/浓缩进行后处理，含金属盐废液分类回收。';
  if (hasAcidGas) {
    quenchAndScrubber =
      '尾气经防倒吸漏斗通入 10% NaOH 或饱和 Na₂CO₃ 碱液吸收（吸收 HBr/HCl/Br₂ 酸雾）；后处理用亚硫酸氢钠溶液洗去残余溴，再水洗干燥。';
  } else if (hasHydride) {
    quenchAndScrubber =
      '冰浴慢速滴加乙酸乙酯或 Fieser 法（n mL H₂O → n mL 15% NaOH → 3n mL H₂O）温和淬灭残余 Al–H，实时排空 H₂↑ 远离火源。';
  } else if (hasAzideOrCyanide) {
    quenchAndScrubber =
      '全程通风橱负压操作并配 NaOH / 次氯酸钠尾气吸收装置；严禁使用重金属盐或酸化浓缩叠氮化物（防 HN₃ 剧毒气体与冲击爆炸）。';
  }

  const ehsAlerts = detectRouteHazardPenalties(
    activeEdges,
    nodeMap,
    new Map(doc.nodes.map((n) => [n.id, computeSummary(n.graph).formula]))
  );

  return {
    chargingOrder,
    tempAtmosphere,
    quenchAndScrubber,
    ehsAlerts,
  };
}
