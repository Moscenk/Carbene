/**
 * Carbene AI 只读化学知识库与内核自检工具集（自动执行，无需写入审批）
 * 让已连接的大模型在回答前主动查阅：
 * 1. 化学物质百科（CAS、熔沸点、pKa、GHS 危害、安全要点、SMILES）
 * 2. 189+ 反应机理知识库（SMIRKS、试剂条件、ΔH‡/ΔS‡、选择性、分步弯箭头）
 * 3. Carbene 本地确定性化学引擎（同锅试剂红牌检查、当前分子反应边 Eyring 分支比、精确质量与结构简式）
 */

import { computeMolecularAnnotation, formatCardFormulaSubscript } from '../kernel/condensedFormula';
import { isTauriRuntime, type AiToolCall, type AiToolDefinition } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
import { searchMechanismVisualAtlas } from '../data/mechanismVisualAtlas';
import { predictPkaAndMicrospecies, recommendReactionConditions } from '../kernel/pkaMicrospeciesEngine';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  analyzeReactionEdge,
  ensureExtendedReactionKbLoaded,
  searchReactionKb,
  type ReactionCategory,
} from '../data/reactionKnowledgeBase';
import { checkReagentCompatibility } from '../kernel/reagentSafety';
import { predictSpectroscopy } from '../kernel/spectroscopyEngine';
import {
  ensureExtendedSubstancesLoaded,
  formatSubstanceForAi,
  lookupPubChem,
  searchLocalSubstances,
  searchSqliteSubstances,
  type SubstanceCategory,
} from '../data/substanceEncyclopedia';
import type { ChemGraph } from '../kernel/types';
import { findSpeciesByQuery, searchSpeciesRegistry } from '../data/speciesRegistry';
import { evaluateRedoxEvidence } from '../kernel/redoxEvidence';

export type ReadOnlyChemToolName =
  | 'get_canvas_state'
  | 'get_reaction_report'
  | 'get_app_state_and_settings'
  | 'lookup_substance_encyclopedia'
  | 'search_reaction_mechanism_kb'
  | 'run_chem_kernel_check'
  | 'search_species_registry'
  | 'get_runtime_capabilities';

export const READONLY_CHEM_TOOL_NAMES = new Set<string>([
  'get_canvas_state',
  'get_reaction_report',
  'get_app_state_and_settings',
  'lookup_substance_encyclopedia',
  'search_reaction_mechanism_kb',
  'run_chem_kernel_check',
  'search_species_registry',
  'get_runtime_capabilities',
]);

export const READONLY_CHEM_AI_TOOLS: AiToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_canvas_state',
      description:
        '实时读取当前画布的完整状态，包括所有分子节点（id、名称、结构简式、分子式、分子量、备注、是否激活）、已有反应连线（含 edge_id）以及当前反应环境条件（温度 K、压力 bar、溶剂）。在操作、删除、修改或对画布物质运行推演前请先调用以获取准确 node_id / edge_id。',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_reaction_report',
      description:
        '读取当前画布某条反应边（或最近推演反应）的完整计算报告，包含标题、结论摘要、反应阶段、ΔG、ΔG‡、产物列表、热力学来源以及高危安全/溶剂冲突提示。',
      parameters: {
        type: 'object',
        properties: {
          edge_id: { type: 'string', description: '可选；指定反应边 ID，省略时默认返回当前活跃或首条反应边的报告' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_app_state_and_settings',
      description:
        '无限制读取 Carbene 当前全部应用设置、打开/关闭的组件窗口状态、当前画布草稿纸文字与附图数量、本地引擎与加速配置以及收藏夹列表（任何权限模式下均自动执行）。',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'lookup_substance_encyclopedia',
      description:
        '查询化学物质数据（三级检索引擎）：(1) 内置 10,000 条 Tier 0 精选（核心高配 316 条含完整实测物性/pKa + 全量含 CAS/分子式/GHS 与安全要点）；(2) 桌面端本地 SQLite FTS5 核心库（carbene_core.sqlite，567,468 条物质 + 12 张参考表，毫秒级支持中英文名与 CAS）；(3) 自动联网检索 PubChem（1.19 亿化合物 + PUG-View GHS 危害摘要）。查询生僻物质时请优先传英文名或 CAS 号以提高命中率。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '中英文名称、缩写、CAS 号或用途关键词（如 DMSO、mCPBA、67-68-5、钯催化）' },
          category: { type: 'string', description: '可选分类过滤（如 常用溶剂、氧化剂与还原剂）' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_reaction_mechanism_kb',
      description:
        '联合检索 Carbene 内置及外置 data/kb/ 共 189+ 条反应机理知识库与 50 套教材级可视弯箭头机理图谱（支持多词分词与中英文同义词如 EAS/SEAr/溴代/FeBr3），返回 SMIRKS、典型试剂、ΔH‡/ΔS‡、选择性规律、分步弯箭头与匹配的 mechanism_atlas_id。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '反应名称、试剂或机理关键词（如 苯 溴代 EAS、Suzuki、Wittig、Diels-Alder、SN2）' },
          category: { type: 'string', description: '可选反应分类' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_chem_kernel_check',
      description:
        '调用 Carbene 确定性化学内核执行即时核查：(1) reagent_safety 同锅试剂安全红牌；(2) reaction_edge 当前激活分子的 Eyring 竞争分支比与拓扑产物预测；(3) active_annotation 精确质量/结构简式/离线 IUPAC；(4) thermodynamics 实时核算当前或指定反应边的 ΔG；(5) pka_solvent 估算当前分子可电离位点 pKa 与推荐反应条件；(6) spectroscopy 预测当前分子的 ¹H/¹³C NMR 与 IR 关键特征峰。',
      parameters: {
        type: 'object',
        properties: {
          mode: {
            type: 'string',
            enum: ['reagent_safety', 'reaction_edge', 'active_annotation', 'thermodynamics', 'pka_solvent', 'spectroscopy'],
            description: '确定性核查模式',
          },
          reagents: { type: 'string', description: '试剂组合字符串（reagent_safety / reaction_edge 模式必填）' },
          edge_id: { type: 'string', description: '可选反应边 ID（thermodynamics 模式使用）' },
          tempK: { type: 'number', description: '反应温度 (K)，默认 298' },
          solvent: {
            type: 'string',
            enum: ['polar_aprotic', 'polar_protic', 'nonpolar'],
            description: '溶剂极性类型，默认 polar_aprotic',
          },
        },
        required: ['mode'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_species_registry',
      description:
        '查询 Carbene 的同素异形体/晶型物种注册表（speciesId、名称、CAS、分子式、结构类型、标准态相态、结构 SMILES）。例如“磷”会列出白磷 P₄ 与红磷，“碳”会列出石墨/金刚石/C₆₀/无定形碳，“7704-34-9”会解析为通用硫默认 α-S₈。用于在添加/反应前确认正确物种与 CAS。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '名称、别名、CAS、speciesId 或分子式（如 磷、白磷、7704-34-9、石墨、C60）' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_runtime_capabilities',
      description:
        '读取当前 Carbene 运行时的真实计算能力与模型状态：桌面/Web、chem-core WASM、xTB 是否可用、ReactionT5 / GraphEdit / Barrier-GNN 等模型是否已安装并就绪、ONNX 套件模型列表、当前半衰期观察窗阈值。用于在解释能垒缺失、反应推演能力限制或决定是否建议用户下载模型前，先确认软件真实状态，禁止编造能力。',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
];

export interface ExecutedReadOnlyToolTrace {
  toolCallId: string;
  toolName: ReadOnlyChemToolName;
  badge: string;
  argsSummary: string;
  hitCount?: number;
  status: 'ok' | 'empty' | 'error';
  resultPreview: string;
  resultText: string;
}

export function isReadOnlyChemTool(name: string): name is ReadOnlyChemToolName {
  return READONLY_CHEM_TOOL_NAMES.has(name);
}

export async function executeReadOnlyChemTool(
  call: AiToolCall,
  activeGraph: ChemGraph | null
): Promise<ExecutedReadOnlyToolTrace> {
  const name = call.name as ReadOnlyChemToolName;
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
  } catch {
    args = {};
  }
  const argsSummary = Object.keys(args).length > 0 ? JSON.stringify(args) : '{}';
  const makePreview = (s: string) => (s.length > 260 ? `${s.slice(0, 260)}…` : s);

  if (name === 'get_canvas_state') {
    const st = useWorkspaceStore.getState();
    const { doc, activeNodeId, sandboxConditions } = st;
    const nodeLines = doc.nodes.map((n, idx) => {
      const sum = computeSummary(n.graph);
      const condensed = formatCardFormulaSubscript(n.graph, 'condensed');
      const activeTag = n.id === activeNodeId ? ' [当前激活]' : '';
      return `${idx + 1}. id="${n.id}" | 名称="${n.title}" | 结构简式=${condensed || '空'} | 分子式=${sum.formula || '空'} | MW=${sum.mol_weight.toFixed(2)}${activeTag}${n.notes ? ` | 备注=${n.notes}` : ''}`;
    });
    const edgeLines = doc.edges.map((e, idx) => {
      const rNames = e.reactants.map((r) => doc.nodes.find((n) => n.id === r.node_id)?.title ?? r.node_id).join(' + ');
      const pNames = e.products.map((p) => doc.nodes.find((n) => n.id === p.node_id)?.title ?? p.node_id).join(' + ');
      return `${idx + 1}. edge_id="${e.id}" | ${rNames} → ${pNames}（条件: ${e.reagents_text || '—'}，步骤: ${e.step_label || '—'}${e.user_edited ? '，已人工编辑' : ''}）`;
    });
    const condLine = `当前环境条件: T=${sandboxConditions.tempK} K (${(sandboxConditions.tempK - 273.15).toFixed(1)} °C), P=${sandboxConditions.pressureBar} bar, 溶剂=${sandboxConditions.solvent}`;
    const resultText = [
      condLine,
      `画布节点 (${doc.nodes.length}):`,
      nodeLines.length > 0 ? nodeLines.join('\n') : '（当前画布为空）',
      edgeLines.length > 0 ? `反应连线 (${doc.edges.length}):\n${edgeLines.join('\n')}` : '反应连线: 无',
    ].join('\n');
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `读取画布 · ${doc.nodes.length} 节点 / ${doc.edges.length} 步反应`,
      argsSummary,
      hitCount: doc.nodes.length + doc.edges.length,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (name === 'get_reaction_report') {
    const st = useWorkspaceStore.getState();
    const edgeId = typeof args.edge_id === 'string' && args.edge_id.trim() ? args.edge_id.trim() : '';
    const targetEdge = edgeId
      ? st.doc.edges.find((e) => e.id === edgeId)
      : st.doc.edges.find((e) => st.lastSandboxReport?.edgeIds?.includes(e.id)) ?? st.doc.edges[0];
    const report = targetEdge
      ? (st.edgeSandboxReports[targetEdge.id] ?? st.lastSandboxReport)
      : st.lastSandboxReport;
    if (!report && !targetEdge) {
      const msg = '当前画布尚无反应边或推演报告。';
      return {
        toolCallId: call.id,
        toolName: name,
        badge: '读取反应报告 · 暂无反应',
        argsSummary,
        hitCount: 0,
        status: 'empty',
        resultPreview: msg,
        resultText: msg,
      };
    }
    const thermo = targetEdge ? st.edgeThermoById[targetEdge.id] : undefined;
    const lines = [
      `反应标题: ${targetEdge?.custom_title || report?.title || targetEdge?.step_label || '未命名反应'}`,
      targetEdge ? `反应边 ID: ${targetEdge.id} | 条件: ${targetEdge.reagents_text || '—'}` : '',
      report?.funnelStage ? `推演阶段: ${report.funnelStage} | 确定度: ${report.confidenceTier ?? '—'}` : '',
      report?.summary ? `结论摘要: ${report.summary}` : '',
      thermo && thermo.deltaGKjMol !== null
        ? `实时 ΔG: ${thermo.deltaGKjMol} kJ/mol (${thermo.source})`
        : report?.stage1DeltaGKjMol !== undefined
          ? `一阶段估算 ΔG: ${report.stage1DeltaGKjMol} kJ/mol`
          : '实时 ΔG: 尚未核算',
      report?.deltaGDaggerKjMol !== undefined
      ? `活化能垒 ΔG‡: ${report.deltaGDaggerKjMol} kJ/mol（来源: ${report.barrierSource ?? '未注明'}）`
      : '活化能垒 ΔG‡: 未计算',
      report?.safetyWarning ? `安全警报: ${report.safetyWarning}` : '',
    report?.kineticsSummary ? `动力学/能垒: ${report.kineticsSummary}` : '',
    report?.halfLifeLabel ? `半衰期: ${report.halfLifeLabel}` : '',
    report?.autoMaterializeDeferredReason ? `未自动写入画布原因: ${report.autoMaterializeDeferredReason}` : '',
      report?.stage1Products && report.stage1Products.length > 0
        ? `产物列表: ${report.stage1Products.map((p) => `${p.title}(${p.formula})`).join('、')}`
        : '',
      ...(() => {
        const doc = st.doc;
        const reactantIds = report?.stage1ReactantIds ?? targetEdge?.reactants.map((r) => r.node_id) ?? [];
        const reactantGraphs = reactantIds
          .map((id: string) => doc.nodes.find((n) => n.id === id)?.graph)
          .filter((g: any): g is any => Boolean(g));
        const productGraphs = (report?.stage1Products ?? []).map((p: any) => p.graph).filter(Boolean);
        const redox = evaluateRedoxEvidence(reactantGraphs as any, productGraphs as any);
        return [`电极电势证据: ${redox.note}`];
      })(),
    ].filter(Boolean);
    const resultText = lines.join('\n');
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `反应报告 · ${(targetEdge?.custom_title || report?.title || '当前反应').slice(0, 18)}`,
      argsSummary,
      hitCount: 1,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (name === 'get_app_state_and_settings') {
    const st = useWorkspaceStore.getState();
    const scratchText = st.doc.scratchpad?.text?.trim() || '（空）';
    const scratchImages = st.doc.scratchpad?.images?.length ?? 0;
    const panels = {
      '3d_inspector': st.show3DDrawer,
      scratchpad: st.showScratchpad,
      stoich_bar: st.showStoichBar,
      batch_drawer: st.showBatchDrawer,
      settings_modal: st.showThemeModal,
      engines_modal: st.showEnginesModal,
      encyclopedia: st.showEncyclopediaModal,
      quantum_lab: st.showQuantumModal,
      periodic_table: st.showPeriodicModal,
      retrosynthesis: st.showRetroModal,
      phase_diagram: st.showPhaseModal,
      macro_lab: st.showMacroLabModal,
      crystal_lab: st.showCrystalModal,
      isomer_explorer: st.showIsomerModal,
    };
    const resultText = JSON.stringify(
      {
        docTitle: st.doc.title,
        themeId: st.themeId,
        uiScale: st.uiScale,
        textScale: st.textScale,
        layoutMode: st.layoutMode,
        autoCheckUpdate: st.autoCheckUpdate,
        reactionModelEnabled: st.reactionModelEnabled,
        sandboxConditions: st.sandboxConditions,
        panels,
        scratchpad: {
          text: scratchText,
          imageCount: scratchImages,
          hasDrawing: Boolean(st.doc.scratchpad?.drawingDataUrl),
        },
        favoriteCount: st.favoriteSubstances.length,
      },
      null,
      2
    );
    return {
      toolCallId: call.id,
      toolName: name,
      badge: '读取应用设置与组件状态',
      argsSummary,
      hitCount: 1,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (name === 'get_runtime_capabilities') {
    const st = useWorkspaceStore.getState();
    const modelList = st.onnxSuiteStatus?.models?.map((m: any) => ({
      key: m.key,
      name: m.name,
      webSupported: Boolean(m.webSupported),
      installed: Boolean(m.installed),
      onnxReady: Boolean(m.onnxReady),
      sizeBytes: m.sizeBytes,
    })) ?? [];
    const capabilities = st.capabilities
      ? {
          xtb: st.capabilities.xtb,
          obabel: st.capabilities.obabel,
          onnx: st.capabilities.onnx,
        }
      : null;
    const payload = {
      runtime: isTauriRuntime() ? 'desktop(Tauri)' : 'web',
      version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown',
      capabilities,
      reactionModelStatus: st.reactionModelStatus
        ? { installed: st.reactionModelStatus.installed, onnxReady: Boolean(st.reactionModelStatus.onnxReady), pythonAvailable: st.reactionModelStatus.pythonAvailable, depsOk: Boolean(st.reactionModelStatus.depsOk), message: st.reactionModelStatus.message }
        : null,
      graphEditModelStatus: st.graphEditModelStatus
        ? { installed: st.graphEditModelStatus.installed, onnxReady: st.graphEditModelStatus.onnxReady, message: st.graphEditModelStatus.message }
        : null,
      onnxSuiteStatus: st.onnxSuiteStatus
        ? { installedCount: st.onnxSuiteStatus.installedCount, totalCount: st.onnxSuiteStatus.totalCount, models: modelList }
        : null,
      reactionHalfLifeThresholdSec: st.reactionHalfLifeThresholdSec,
      notes:
        'Web 端不能运行桌面 xTB/ORT；Web 可运行 chem-core WASM、GraphEdit-BE ONNX 与用户安装的小模型；未安装 Barrier-GNN/ReactionT5 时必须显示“未计算/未安装”，不得假定可用。',
    };
    const resultText = JSON.stringify(payload, null, 2);
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `运行能力 · ${payload.runtime}`,
      argsSummary,
      hitCount: 1,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (name === 'search_species_registry') {
    const q = String(args.query || '').trim();
    const exact = q ? findSpeciesByQuery(q) : null;
    const hits = q ? searchSpeciesRegistry(q) : [];
    if (hits.length === 0 && !exact) {
      const msg = `物种注册表未找到与「${q}」匹配的同素异形体/晶型条目。`;
      return {
        toolCallId: call.id,
        toolName: name,
        badge: `物种注册表("${q}") · 0 条`,
        argsSummary,
        hitCount: 0,
        status: 'empty',
        resultPreview: msg,
        resultText: msg,
      };
    }
    const rows = hits.map((sp) => {
      const counts = Object.entries(sp.elementCounts).map(([z, c]) => `${z}×${c}`).join(' ');
      return [
        `speciesId=${sp.speciesId} | 名称=${sp.nameZh} / ${sp.nameEn} | CAS=${sp.casPrimary ?? '—'}${sp.casAliases?.length ? ` (通用别名 CAS: ${sp.casAliases.join(', ')})` : ''}`,
        `分子式=${sp.formulaDisplay} | 计量单元=${sp.formulaUnit} | 元素计数=${counts} | MW=${sp.mw}`,
        `结构类型=${sp.structureKind} | 晶型/形态=${sp.allotrope ?? '—'} | STP 相态=${sp.phaseAtSTP} | 热力学键=${sp.thermoKey ?? '—'}`,
        sp.notes ? `说明: ${sp.notes}` : '',
      ].filter(Boolean).join('\n');
    });
    const resultText = (exact ? `默认解析: ${exact.speciesId} — ${exact.nameZh}\n\n` : '') + rows.join('\n\n');
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `物种注册表("${q}") · 命中 ${rows.length || 1} 条`,
      argsSummary,
      hitCount: rows.length || 1,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (name === 'lookup_substance_encyclopedia') {
    await ensureExtendedSubstancesLoaded();
    const q = String(args.query || '').trim();
    const cat = args.category ? (String(args.category) as SubstanceCategory) : undefined;
    const hits = searchLocalSubstances(q, cat).slice(0, 5);
    if (hits.length > 0) {
      const resultText = hits.map(formatSubstanceForAi).join('\n\n');
      return {
        toolCallId: call.id,
        toolName: name,
        badge: `Tier 0 极速库("${q}") · 命中 ${hits.length} 条`,
        argsSummary,
        hitCount: hits.length,
        status: 'ok',
        resultPreview: makePreview(resultText),
        resultText,
      };
    }
    const sqlHits = await searchSqliteSubstances(q, cat, 5, 'tier0_first');
    if (sqlHits.length > 0) {
      const hasT1 = sqlHits.some((h) => (h.tier ?? 1) > 0);
      const resultText = sqlHits.map(formatSubstanceForAi).join('\n\n');
      return {
        toolCallId: call.id,
        toolName: name,
        badge: `${hasT1 ? 'Tier 1 离线库' : 'SQLite 离线库'}("${q}") · 命中 ${sqlHits.length} 条`,
        argsSummary,
        hitCount: sqlHits.length,
        status: 'ok',
        resultPreview: makePreview(resultText),
        resultText,
      };
    }
    const online = await lookupPubChem(q);
    if (!online) {
      const resultText =
        `本地速查表、本地 SQLite 离线库与 PubChem 在线库均未找到与「${q}」匹配的词条。` +
        `可尝试使用英文 IUPAC/通用名或 CAS 号重试；若仍未命中，请如实告知用户不要编造物性数据。`;
      return {
        toolCallId: call.id,
        toolName: name,
        badge: `物质检索("${q}") · 无命中`,
        argsSummary,
        hitCount: 0,
        status: 'empty',
        resultPreview: resultText,
        resultText,
      };
    }
    const resultText = formatSubstanceForAi(online);
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `PubChem 在线("${q}") · CID ${online.cid}`,
      argsSummary,
      hitCount: 1,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (name === 'search_reaction_mechanism_kb') {
    await ensureExtendedReactionKbLoaded();
    const q = String(args.query || '').trim();
    const cat = args.category ? (String(args.category) as ReactionCategory) : undefined;
    const kbHits = searchReactionKb(q, cat).slice(0, 5);
    const atlasHits = searchMechanismVisualAtlas(q, 4);
    const totalHits = kbHits.length + atlasHits.length;
    if (totalHits === 0) {
      const resultText = `未在 189+ 本地反应机理知识库与 50 套可视机理图谱中找到与「${q}」匹配的词条。`;
      return {
        toolCallId: call.id,
        toolName: name,
        badge: `机理知识库("${q}") · 无命中`,
        argsSummary,
        hitCount: 0,
        status: 'empty',
        resultPreview: resultText,
        resultText,
      };
    }
    const kbText = kbHits
      .map((e) =>
        [
          `【${e.nameZh} (${e.nameEn})】分类: ${e.category} | 来源: ${e.sourceRef}`,
          `  SMIRKS: ${e.smirks || '—'}`,
          `  典型试剂: ${e.typicalReagents}`,
          `  动力学参考: ΔH‡ ≈ ${e.typicalDeltaHKj} kJ/mol, ΔS‡ ≈ ${e.typicalDeltaSJ} J/(mol·K)`,
          `  条件与选择性: ${e.conditionsNote}；${e.selectivity}`,
          `  关键步骤: ${e.steps.map((s, i) => `${i + 1}.${s.title} (${s.arrowSummary}): ${s.detail}`).join(' | ')}`,
        ].join('\n')
      )
      .join('\n\n');
    const atlasText = atlasHits
      .map(
        (m) =>
          `[图谱 mechanism_atlas_id="${m.id}"] ${m.titleZh}（${m.equationSummary || m.domain}） · 共 ${m.steps.length} 步: ${m.steps.map((s) => s.title).join(' → ')}`
      )
      .join('\n');
    const resultText = [
      kbText ? `=== 反应机理库（命中 ${kbHits.length} 条）===\n${kbText}` : '',
      atlasText ? `=== 可视弯箭头机理图谱（命中 ${atlasHits.length} 套）===\n${atlasText}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `机理库("${q.slice(0, 14)}") · ${kbHits.length} 词条 + ${atlasHits.length} 图谱`,
      argsSummary,
      hitCount: totalHits,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  // run_chem_kernel_check
  const mode = String(args.mode || 'reagent_safety');
  if (mode === 'reagent_safety') {
    const reagents = String(args.reagents || '').trim();
    const conflicts = checkReagentCompatibility(reagents);
    if (conflicts.length === 0) {
      const resultText = `同锅试剂相容性引擎对「${reagents}」未检出高危爆炸/剧烈放热红牌冲突（仍须遵守常规实验室 SOP）。`;
      return {
        toolCallId: call.id,
        toolName: name,
        badge: '同锅安全核查 · 未见红牌',
        argsSummary,
        hitCount: 0,
        status: 'ok',
        resultPreview: resultText,
        resultText,
      };
    }
    const resultText = conflicts
      .map((c) => `[${c.severity.toUpperCase()}] ${c.title}: ${c.detail}`)
      .join('\n');
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `同锅安全核查 · ${conflicts.length} 项警告`,
      argsSummary,
      hitCount: conflicts.length,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (mode === 'thermodynamics') {
    const st = useWorkspaceStore.getState();
    const edgeId =
      (typeof args.edge_id === 'string' && args.edge_id.trim()) ||
      st.lastSandboxReport?.edgeIds?.[0] ||
      st.doc.edges[0]?.id;
    if (!edgeId) {
      const msg = '当前画布暂无可核算 ΔG 的反应边。';
      return {
        toolCallId: call.id,
        toolName: name,
        badge: '热力学核算 · 无反应边',
        argsSummary,
        hitCount: 0,
        status: 'empty',
        resultPreview: msg,
        resultText: msg,
      };
    }
    await st.computeEdgeThermodynamics(edgeId, Number(args.tempK) || st.sandboxConditions.tempK);
    const updated = useWorkspaceStore.getState().edgeThermoById[edgeId];
    const resultText =
      updated && updated.deltaGKjMol !== null
        ? `反应边 ${edgeId} 实时热力学核算完成：ΔG ≈ ${updated.deltaGKjMol > 0 ? '+' : ''}${updated.deltaGKjMol} kJ/mol（来源：${updated.source}）`
        : `反应边 ${edgeId} 暂未能计算有效 ΔG：${updated?.summary || '缺少基线数据'}`;
    return {
      toolCallId: call.id,
      toolName: name,
      badge:
        updated && updated.deltaGKjMol !== null
          ? `热力学 ΔG ≈ ${updated.deltaGKjMol} kJ/mol`
          : '热力学核算 · 数据不足',
      argsSummary,
      hitCount: updated?.deltaGKjMol !== null ? 1 : 0,
      status: updated?.deltaGKjMol !== null ? 'ok' : 'empty',
      resultPreview: resultText,
      resultText,
    };
  }

  if (mode === 'pka_solvent') {
    if (!activeGraph || activeGraph.atoms.length === 0) {
      const msg = '当前画布未选中非空分子节点。';
      return { toolCallId: call.id, toolName: name, badge: 'pKa/溶剂 · 空分子', argsSummary, hitCount: 0, status: 'empty', resultPreview: msg, resultText: msg };
    }
    const pka = predictPkaAndMicrospecies(activeGraph);
    const recs = recommendReactionConditions(activeGraph);
    const resultText = [
      `pKa 位点 (${pka.sites.length}): ${pka.sites.map((s) => `${s.groupLabel} (${s.kind}, pKa≈${s.pka.toFixed(1)})`).join('；') || '无显著可电离位点'}`,
      pka.isoelectricPoint !== null ? `等电点 pI ≈ ${pka.isoelectricPoint.toFixed(2)}` : '',
      `推荐条件 (${recs.length}): ${recs.slice(0, 3).map((r) => `${r.goal} → ${r.solvent} (${r.tempRange})`).join('；') || '—'}`,
    ].filter(Boolean).join('\n');
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `pKa/溶剂 · ${pka.sites.length} 位点`,
      argsSummary,
      hitCount: pka.sites.length,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (mode === 'spectroscopy') {
    if (!activeGraph || activeGraph.atoms.length === 0) {
      const msg = '当前画布未选中非空分子节点。';
      return { toolCallId: call.id, toolName: name, badge: '波谱预测 · 空分子', argsSummary, hitCount: 0, status: 'empty', resultPreview: msg, resultText: msg };
    }
    const spec = predictSpectroscopy(activeGraph, { solvent: 'CDCl3' });
    const resultText = [
      `¹H NMR (${spec.hnmr.length} 组峰): ${spec.hnmr.slice(0, 8).map((p) => `δ ${p.shiftPpm.toFixed(2)} (${p.multiplicity}, ${p.protons}H)`).join(', ') || '—'}`,
      `¹³C NMR (${spec.cnmr.length} 组峰): ${spec.cnmr.slice(0, 8).map((p) => `δ ${p.shiftPpm.toFixed(1)}`).join(', ') || '—'}`,
      `IR 特征吸收 (${spec.ir.peaks.length}): ${spec.ir.peaks.slice(0, 6).map((p) => `${Math.round(p.wavenumber)} cm⁻¹ (${p.assignment})`).join(', ') || '—'}`,
    ].join('\n');
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `波谱预测 · ${spec.hnmr.length}H / ${spec.cnmr.length}C / ${spec.ir.peaks.length}IR`,
      argsSummary,
      hitCount: spec.hnmr.length + spec.cnmr.length + spec.ir.peaks.length,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  if (mode === 'active_annotation') {
    if (!activeGraph || activeGraph.atoms.length === 0) {
      return {
        toolCallId: call.id,
        toolName: name,
        badge: '结构标注核查 · 空分子',
        argsSummary,
        hitCount: 0,
        status: 'empty',
        resultPreview: '当前画布未选中非空分子节点。',
        resultText: '当前画布未选中非空分子节点。',
      };
    }
    const ann = computeMolecularAnnotation(activeGraph);
    const resultText = `分子式: ${ann.formula} | 结构简式: ${ann.condensedFormula} | 分子量 MW: ${ann.molWeight.toFixed(2)} | 精确质量 Exact Mass: ${ann.exactMass.toFixed(4)} | 离线 IUPAC: ${ann.iupacName || '—'}`;
    return {
      toolCallId: call.id,
      toolName: name,
      badge: `结构标注 · ${ann.formula} (MW ${ann.molWeight.toFixed(2)})`,
      argsSummary,
      hitCount: 1,
      status: 'ok',
      resultPreview: makePreview(resultText),
      resultText,
    };
  }

  // reaction_edge
  if (!activeGraph || activeGraph.atoms.length === 0) {
    return {
      toolCallId: call.id,
      toolName: name,
      badge: '反应边预测 · 无激活分子',
      argsSummary,
      hitCount: 0,
      status: 'empty',
      resultPreview: '当前画布无激活底物分子，无法运行反应边 Eyring 分支比计算。',
      resultText: '当前画布无激活底物分子，无法运行反应边 Eyring 分支比计算。',
    };
  }
  await ensureExtendedReactionKbLoaded();
  const reagents = String(args.reagents || '').trim();
  const tempK = Number(args.tempK) || 298;
  const solvent = (args.solvent as 'polar_aprotic' | 'polar_protic' | 'nonpolar') || 'polar_aprotic';
  const analysis = analyzeReactionEdge(activeGraph, reagents, {
    tempK,
    solvent,
    energyMode: 'thermal',
  });
  const lines = [
    `底物特征: ${analysis.substrateFeatures.join('、') || '未识别特定官能团'}`,
    analysis.reagentConflicts.length > 0
      ? `安全红牌: ${analysis.reagentConflicts.map((c) => `${c.title}(${c.detail})`).join('；')}`
      : '同锅试剂安全核查: 无红牌冲突',
    analysis.matches.length > 0
      ? `匹配路径 (T=${tempK}K, ${solvent}):\n${analysis.matches
          .slice(0, 4)
          .map(
            (m) =>
              `- ${m.entry.nameZh}: 分支比 ${m.branchingPercent}%, ΔG‡=${m.effectiveBarrierKj} kJ/mol, 产物=${m.productFormula ?? '参见机理'}, 理由=${m.reason}`
          )
          .join('\n')}`
      : '未匹配到直接竞争路径。',
  ];
  const resultText = lines.join('\n');
  return {
    toolCallId: call.id,
    toolName: name,
    badge: `反应边预测 · 命中 ${analysis.matches.length} 条路径`,
    argsSummary,
    hitCount: analysis.matches.length,
    status: analysis.matches.length > 0 ? 'ok' : 'empty',
    resultPreview: makePreview(resultText),
    resultText,
  };
}
