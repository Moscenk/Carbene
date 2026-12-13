/**
 * Carbene AI 画布写入工具集（严格人工审批门控 · Human-in-the-Loop）
 *
 * 模型可以调用这些工具向画布提议写入分子节点、多步合成路线、反应边或实验笔记，
 * 但所有写操作默认处于 pending 状态，必须由用户在界面中显式点击「批准并写入画布」后才会执行。
 */

import {
  analyzeGraph,
  parseMolfileV2000,
  recomputeCanvasDag,
  type AiToolCall,
  type AiToolDefinition,
} from './kernelBridge';
import { computeSummary } from './localKernel';
import type { CanvasDocument, CanvasNode, ChemGraph } from './types';
import { lookupStructureByName } from '../services/lookupService';
import {
  clean2DGraphWorker,
  sanitizeStereoGraphWorker,
  smilesTo2DMolfileWorker,
} from '../services/oclWorkerClient';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export type CanvasToolName =
  | 'add_molecule_node'
  | 'add_reaction_route'
  | 'connect_reaction_edge'
  | 'update_node_notes'
  | 'replace_node_structure';

export interface RouteNodeDraft {
  key: string;
  title: string;
  smiles: string;
  notes?: string;
}

export interface RouteStepDraft {
  from_key: string;
  to_key: string;
  reagents: string;
  yield_percent?: number;
  start_mass_g?: number;
}

export type CanvasToolArgs =
  | {
      tool: 'add_molecule_node';
      title: string;
      smiles: string;
      notes?: string;
      x?: number;
      y?: number;
    }
  | {
      tool: 'add_reaction_route';
      title?: string;
      nodes: RouteNodeDraft[];
      steps: RouteStepDraft[];
    }
  | {
      tool: 'connect_reaction_edge';
      from_node_id: string;
      to_node_id: string;
      reagents: string;
      yield_percent?: number;
      start_mass_g?: number;
    }
  | {
      tool: 'update_node_notes';
      node_id: string;
      title?: string;
      notes?: string;
    }
  | {
      tool: 'replace_node_structure';
      node_id: string;
      title?: string;
      smiles: string;
      notes?: string;
    };

export type ProposalStatus = 'pending' | 'executing' | 'approved' | 'rejected' | 'error';

export interface CanvasToolProposal {
  id: string;
  name: CanvasToolName;
  label: string;
  summary: string;
  details: string[];
  args: CanvasToolArgs;
  status: ProposalStatus;
  resultMessage?: string;
}

export const CANVAS_AI_TOOLS: AiToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'add_molecule_node',
      description:
        '向化学画布新增一个分子节点（需经用户人工批准后才会实际写入画布）。请提供标准 SMILES 与清晰的中文/英文分子标题。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '分子节点标题（如：阿司匹林、水杨酸、1-溴丁烷）' },
          smiles: { type: 'string', description: '规范 SMILES 字符串（如 CC(=O)Oc1ccccc1C(=O)O）' },
          notes: { type: 'string', description: '可选的实验备注、机理提示或理化说明' },
          x: { type: 'number', description: '可选画布 X 坐标' },
          y: { type: 'number', description: '可选画布 Y 坐标' },
        },
        required: ['title', 'smiles'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_reaction_route',
      description:
        '向画布一次性提议写入一条完整的多步合成路线（包含多个分子节点与反应箭头连线，需用户人工批准后才会写入）。适合设计合成路线或构建教学机理步骤。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '路线标题（如：水杨酸乙酰化制备阿司匹林）' },
          nodes: {
            type: 'array',
            description: '路线中涉及的分子节点列表',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string', description: '本路线内唯一短标识（如 n1, n2, n3）' },
                title: { type: 'string', description: '节点名称' },
                smiles: { type: 'string', description: '规范 SMILES' },
                notes: { type: 'string', description: '可选备注' },
              },
              required: ['key', 'title', 'smiles'],
            },
          },
          steps: {
            type: 'array',
            description: '串联分子节点的反应步骤',
            items: {
              type: 'object',
              properties: {
                from_key: { type: 'string', description: '反应物节点 key' },
                to_key: { type: 'string', description: '产物节点 key' },
                reagents: { type: 'string', description: '试剂与反应条件（如 Ac₂O / H₂SO₄, 70°C）' },
                yield_percent: { type: 'number', description: '单步预估收率 (1-100)' },
                start_mass_g: { type: 'number', description: '仅起始步可选填初始投料质量 (g)' },
              },
              required: ['from_key', 'to_key', 'reagents'],
            },
          },
        },
        required: ['nodes', 'steps'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connect_reaction_edge',
      description:
        '在画布上已有的两个分子节点之间建立反应箭头连线（需用户人工批准后生效）。请使用系统上下文中提供的真实 node_id。',
      parameters: {
        type: 'object',
        properties: {
          from_node_id: { type: 'string', description: '起始反应物节点 ID' },
          to_node_id: { type: 'string', description: '目标产物节点 ID' },
          reagents: { type: 'string', description: '试剂与反应条件文本' },
          yield_percent: { type: 'number', description: '收率百分比 (1-100)，默认 85' },
          start_mass_g: { type: 'number', description: '可选反应物投料克数 (g)，默认 5.0' },
        },
        required: ['from_node_id', 'to_node_id', 'reagents'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_node_notes',
      description: '修改画布上指定已有节点的标题或实验笔记（需用户人工批准后生效）。',
      parameters: {
        type: 'object',
        properties: {
          node_id: { type: 'string', description: '已有节点 ID' },
          title: { type: 'string', description: '可选新标题' },
          notes: { type: 'string', description: '可选新实验笔记/机理说明' },
        },
        required: ['node_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'replace_node_structure',
      description: '将画布上某个已有节点替换为新的分子结构（SMILES），需用户人工批准后生效。',
      parameters: {
        type: 'object',
        properties: {
          node_id: { type: 'string', description: '要替换的已有节点 ID' },
          smiles: { type: 'string', description: '新结构规范 SMILES' },
          title: { type: 'string', description: '可选新标题' },
          notes: { type: 'string', description: '可选备注' },
        },
        required: ['node_id', 'smiles'],
      },
    },
  },
];

function asNonEmptyString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function asOptionalNumber(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function normalizeProposal(
  rawId: string,
  rawName: string,
  rawObj: Record<string, unknown>
): CanvasToolProposal | null {
  const name = rawName.trim() as CanvasToolName;

  if (name === 'add_molecule_node') {
    const title = asNonEmptyString(rawObj.title) || asNonEmptyString(rawObj.name);
    const smiles = asNonEmptyString(rawObj.smiles);
    if (!smiles) return null;
    const notes = asNonEmptyString(rawObj.notes) || undefined;
    const x = asOptionalNumber(rawObj.x);
    const y = asOptionalNumber(rawObj.y);
    const displayTitle = title || smiles;
    const details = [`SMILES: ${smiles}`];
    if (notes) details.push(`备注: ${notes}`);
    return {
      id: rawId,
      name,
      label: '新增分子节点',
      summary: `写入「${displayTitle}」到画布`,
      details,
      args: { tool: 'add_molecule_node', title: displayTitle, smiles, notes, x, y },
      status: 'pending',
    };
  }

  if (name === 'add_reaction_route') {
    const routeTitle = asNonEmptyString(rawObj.title) || undefined;
    const rawNodes = Array.isArray(rawObj.nodes) ? rawObj.nodes : [];
    const rawSteps = Array.isArray(rawObj.steps) ? rawObj.steps : [];
    const nodes: RouteNodeDraft[] = rawNodes
      .map((item, idx): RouteNodeDraft | null => {
        if (!item || typeof item !== 'object') return null;
        const o = item as Record<string, unknown>;
        const smiles = asNonEmptyString(o.smiles);
        if (!smiles) return null;
        return {
          key: asNonEmptyString(o.key) || `n${idx + 1}`,
          title: asNonEmptyString(o.title) || asNonEmptyString(o.name) || `分子 ${idx + 1}`,
          smiles,
          notes: asNonEmptyString(o.notes) || undefined,
        };
      })
      .filter((x): x is RouteNodeDraft => x !== null);
    if (nodes.length === 0) return null;

    const validKeys = new Set(nodes.map((n) => n.key));
    const steps: RouteStepDraft[] = rawSteps
      .map((item): RouteStepDraft | null => {
        if (!item || typeof item !== 'object') return null;
        const o = item as Record<string, unknown>;
        const from_key = asNonEmptyString(o.from_key) || asNonEmptyString(o.from);
        const to_key = asNonEmptyString(o.to_key) || asNonEmptyString(o.to);
        if (!validKeys.has(from_key) || !validKeys.has(to_key) || from_key === to_key) return null;
        return {
          from_key,
          to_key,
          reagents: asNonEmptyString(o.reagents) || '反应条件待定',
          yield_percent: asOptionalNumber(o.yield_percent),
          start_mass_g: asOptionalNumber(o.start_mass_g),
        };
      })
      .filter((x): x is RouteStepDraft => x !== null);

    const nodeMap = new Map(nodes.map((n) => [n.key, n]));
    const details: string[] = [
      ...nodes.map((n) => `分子 [${n.key}] ${n.title} · ${n.smiles}`),
      ...steps.map((s) => {
        const fromName = nodeMap.get(s.from_key)?.title ?? s.from_key;
        const toName = nodeMap.get(s.to_key)?.title ?? s.to_key;
        const yText = s.yield_percent !== undefined ? ` (${s.yield_percent}%)` : '';
        return `反应：${fromName} —[${s.reagents}${yText}]→ ${toName}`;
      }),
    ];
    return {
      id: rawId,
      name,
      label: '写入多步合成路线',
      summary: routeTitle
        ? `写入「${routeTitle}」（${nodes.length} 个分子，${steps.length} 步反应）`
        : `写入 ${nodes.length} 个分子节点与 ${steps.length} 条反应边`,
      details,
      args: { tool: 'add_reaction_route', title: routeTitle, nodes, steps },
      status: 'pending',
    };
  }

  if (name === 'connect_reaction_edge') {
    const from_node_id = asNonEmptyString(rawObj.from_node_id);
    const to_node_id = asNonEmptyString(rawObj.to_node_id);
    const reagents = asNonEmptyString(rawObj.reagents);
    if (!from_node_id || !to_node_id || from_node_id === to_node_id) return null;
    const yield_percent = asOptionalNumber(rawObj.yield_percent);
    const start_mass_g = asOptionalNumber(rawObj.start_mass_g);
    return {
      id: rawId,
      name,
      label: '建立反应连线',
      summary: `连接 ${from_node_id} → ${to_node_id}`,
      details: [
        `试剂/条件：${reagents || '待填写'}`,
        ...(yield_percent !== undefined ? [`收率：${yield_percent}%`] : []),
      ],
      args: {
        tool: 'connect_reaction_edge',
        from_node_id,
        to_node_id,
        reagents,
        yield_percent,
        start_mass_g,
      },
      status: 'pending',
    };
  }

  if (name === 'update_node_notes') {
    const node_id = asNonEmptyString(rawObj.node_id);
    const title = asNonEmptyString(rawObj.title) || undefined;
    const notes = asNonEmptyString(rawObj.notes) || undefined;
    if (!node_id || (!title && !notes)) return null;
    const details: string[] = [`目标节点：${node_id}`];
    if (title) details.push(`新标题：${title}`);
    if (notes) details.push(`新备注：${notes}`);
    return {
      id: rawId,
      name,
      label: '更新节点信息',
      summary: `更新节点 ${node_id} 的标题/实验备注`,
      details,
      args: { tool: 'update_node_notes', node_id, title, notes },
      status: 'pending',
    };
  }

  if (name === 'replace_node_structure') {
    const node_id = asNonEmptyString(rawObj.node_id);
    const smiles = asNonEmptyString(rawObj.smiles);
    const title = asNonEmptyString(rawObj.title) || undefined;
    const notes = asNonEmptyString(rawObj.notes) || undefined;
    if (!node_id || !smiles) return null;
    return {
      id: rawId,
      name,
      label: '替换节点结构',
      summary: `替换节点 ${node_id} 为 ${title || smiles}`,
      details: [`新 SMILES: ${smiles}`, ...(notes ? [`备注: ${notes}`] : [])],
      args: { tool: 'replace_node_structure', node_id, smiles, title, notes },
      status: 'pending',
    };
  }

  return null;
}

/**
 * 解析模型发起的画布写入提议：
 * 同时支持标准 OpenAI `tool_calls` 与回退的 ```carbene-tool JSON``` 代码块。
 */
export function parseCanvasToolProposals(
  nativeToolCalls: AiToolCall[],
  assistantText: string
): CanvasToolProposal[] {
  const proposals: CanvasToolProposal[] = [];

  for (let i = 0; i < nativeToolCalls.length; i++) {
    const tc = nativeToolCalls[i];
    try {
      const parsed = JSON.parse(tc.arguments) as Record<string, unknown>;
      const item = normalizeProposal(tc.id || `tc_${Date.now()}_${i}`, tc.name, parsed);
      if (item) proposals.push(item);
    } catch {
      // 忽略无法解析的残缺参数
    }
  }

  // 兼容不支持原生 function calling 的轻量模型：支持 ```carbene-tool { "tool": "...", ... } ```
  const fenceRegex = /```carbene-tool\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  let blockIdx = 0;
  while ((match = fenceRegex.exec(assistantText)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim()) as Record<string, unknown> | Array<Record<string, unknown>>;
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of items) {
        const toolName = asNonEmptyString(entry.tool) || asNonEmptyString(entry.name);
        const argObj =
          entry.arguments && typeof entry.arguments === 'object'
            ? (entry.arguments as Record<string, unknown>)
            : entry;
        const item = normalizeProposal(
          `fence_${Date.now()}_${blockIdx++}`,
          toolName,
          argObj
        );
        if (item) proposals.push(item);
      }
    } catch {
      // ignore invalid JSON block
    }
  }

  return proposals;
}

export function stripToolFencesForDisplay(text: string): string {
  return text.replace(/```carbene-tool\s*[\s\S]*?```/gi, '').trim();
}

/** 从标题中抽取候选分子名称（如 "步骤 2 · 四氢化萘（四氢萘）" -> ["四氢化萘", "四氢萘"]） */
function extractCandidateNames(title?: string): string[] {
  if (!title) return [];
  const cleaned = title
    .replace(/^步骤\s*\d+\s*[·:：\-–—]\s*/i, '')
    .replace(/^\[[^\]]+\]\s*/, '')
    .trim();
  const out: string[] = [];
  const pushUnique = (s: string) => {
    const t = s.trim();
    if (t && !out.includes(t)) out.push(t);
  };
  pushUnique(cleaned);
  // 拆开中英文括号中的主名称与别名
  const mainPart = cleaned.replace(/[（(][^）)]*[）)]/g, '').trim();
  pushUnique(mainPart);
  const parenRegex = /[（(]([^）)]+)[）)]/g;
  let m: RegExpExecArray | null;
  while ((m = parenRegex.exec(cleaned)) !== null) {
    for (const part of m[1].split(/[\/、,;；]/)) {
      pushUnique(part);
    }
  }
  return out;
}

/**
 * 针对大模型最常见的 SMILES 语法笔误（漏写闭合环号如 C1CCCc2ccccc2、漏写右括号）做确定性启发式修复。
 */
export function repairSimpleSmilesSyntax(smiles: string): string | null {
  let s = smiles.trim().replace(/\s+/g, '');
  if (!s) return null;

  // 1. 补全未闭合的圆括号
  let openParens = 0;
  for (const ch of s) {
    if (ch === '(') openParens++;
    else if (ch === ')' && openParens > 0) openParens--;
  }
  if (openParens > 0) {
    s += ')'.repeat(openParens);
  }

  // 2. 统计方括号外出现次数为奇数的环编号（如 C1CCCc2ccccc2 缺一个 1）
  const digitCounts = new Map<string, number>();
  let inBracket = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '[') {
      inBracket = true;
      continue;
    }
    if (ch === ']') {
      inBracket = false;
      continue;
    }
    if (!inBracket && ch >= '1' && ch <= '9') {
      digitCounts.set(ch, (digitCounts.get(ch) ?? 0) + 1);
    }
  }

  const danglingDigits = Array.from(digitCounts.entries())
    .filter(([, cnt]) => cnt % 2 === 1)
    .map(([d]) => d);

  if (danglingDigits.length > 0) {
    s += danglingDigits.join('');
  }

  return s !== smiles.trim() ? s : null;
}

async function buildAnalyzedGraphFromSmiles(
  smilesOrName: string,
  nodeId: string,
  fallbackTitle?: string
): Promise<{ graph: ChemGraph; resolvedSmiles: string; repairNote?: string }> {
  const rawSmiles = smilesOrName.trim();
  let targetSmiles = rawSmiles;
  let mol2d = '';
  let repairNote: string | undefined;

  // 1. 直接解析模型给出的 SMILES
  try {
    mol2d = await smilesTo2DMolfileWorker(targetSmiles);
  } catch (rawErr) {
    // 2. 优先按分子标题走确定性查库（本地字典 / 离线 IUPAC / OPSIN / PubChem）修正模型手误 SMILES
    const candidates = [
      ...extractCandidateNames(fallbackTitle),
      rawSmiles,
    ];
    let recovered = false;
    for (const cand of candidates) {
      try {
        const hit = await lookupStructureByName(cand);
        if (hit.smiles && hit.smiles !== rawSmiles) {
          mol2d = await smilesTo2DMolfileWorker(hit.smiles);
          targetSmiles = hit.smiles;
          repairNote = `${fallbackTitle || rawSmiles}：模型 SMILES 语法有误，已按名称确定性修正为 ${hit.smiles}`;
          recovered = true;
          break;
        }
      } catch {
        // 继续尝试下一个候选名
      }
    }

    // 3. 若名称查库未命中，尝试启发式补全悬空环闭合号 / 括号
    if (!recovered) {
      const repaired = repairSimpleSmilesSyntax(rawSmiles);
      if (repaired) {
        try {
          mol2d = await smilesTo2DMolfileWorker(repaired);
          targetSmiles = repaired;
          repairNote = `${fallbackTitle || rawSmiles}：已自动补全 SMILES 环闭合/括号 (${repaired})，请核验`;
          recovered = true;
        } catch {
          // 仍失败则抛出清晰错误
        }
      }
    }

    if (!recovered) {
      const msg = rawErr instanceof Error ? rawErr.message : String(rawErr);
      throw new Error(
        `无法解析「${fallbackTitle || rawSmiles}」的 SMILES（${rawSmiles}）：${msg}。可点击卡片中的「编辑 SMILES」手动修正后重试。`
      );
    }
  }

  let [, parsedGraph] = await parseMolfileV2000(mol2d, nodeId);
  try {
    const cleaned = await clean2DGraphWorker(parsedGraph);
    parsedGraph.atoms.forEach((a) => {
      if (cleaned[a.id]) {
        a.pos_2d = cleaned[a.id];
        a.pos_3d = null;
      }
    });
  } catch {
    // 保留 OCL 生成坐标
  }
  try {
    const sanitized = await sanitizeStereoGraphWorker(parsedGraph, false);
    parsedGraph = sanitized.graph;
  } catch {
    // fallback to parsed stereo
  }
  const analyzed = await analyzeGraph(parsedGraph, true);
  return {
    graph: { ...analyzed.graph, id: nodeId },
    resolvedSmiles: targetSmiles,
    repairNote,
  };
}

/**
 * 仅在用户点击「批准并写入画布」后执行！
 */
export async function executeCanvasToolProposal(
  proposal: CanvasToolProposal
): Promise<string> {
  const store = useWorkspaceStore.getState();
  const { args } = proposal;

  if (args.tool === 'add_molecule_node') {
    const nodeId = `node-ai-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const { graph, resolvedSmiles, repairNote } = await buildAnalyzedGraphFromSmiles(
      args.smiles,
      nodeId,
      args.title
    );
    const doc = useWorkspaceStore.getState().doc;
    const x = args.x ?? 80 + (doc.nodes.length % 4) * 340;
    const y = args.y ?? 120 + Math.floor(doc.nodes.length / 4) * 280;
    const newNode: CanvasNode = {
      id: nodeId,
      title: args.title,
      x,
      y,
      graph,
      notes: args.notes || `由 AI 副驾驶提议并经人工批准写入（SMILES: ${resolvedSmiles}）`,
    };
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: [...doc.nodes, newNode],
    };
    useWorkspaceStore.setState((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: nextDoc,
      activeNodeId: nodeId,
      editingNodeId: null,
      statusMessage: `已批准并写入分子「${args.title}」（${computeSummary(graph).formula}）`,
    }));
    void useWorkspaceStore.getState().refreshActive3D();
    return repairNote
      ? `已写入分子「${args.title}」（${computeSummary(graph).formula}）· ${repairNote}`
      : `已写入分子「${args.title}」（${computeSummary(graph).formula}）`;
  }

  if (args.tool === 'add_reaction_route') {
    const doc = useWorkspaceStore.getState().doc;
    const baseY =
      doc.nodes.length === 0
        ? 110
        : Math.max(...doc.nodes.map((n) => n.y)) + 310;
    const baseTs = Date.now();
    const keyToNodeId = new Map<string, string>();
    const newNodes: CanvasNode[] = [];
    const repairs: string[] = [];

    for (let i = 0; i < args.nodes.length; i++) {
      const item = args.nodes[i];
      const nodeId = `node-ai-${baseTs}-${i}`;
      const { graph, resolvedSmiles, repairNote } = await buildAnalyzedGraphFromSmiles(
        item.smiles,
        nodeId,
        item.title
      );
      if (repairNote) repairs.push(repairNote);
      keyToNodeId.set(item.key, nodeId);
      newNodes.push({
        id: nodeId,
        title: item.title,
        x: 60 + i * 430,
        y: baseY,
        graph,
        notes: item.notes || `由 AI 副驾驶路线提议并经人工批准写入（SMILES: ${resolvedSmiles}）`,
      });
    }

    const producedKeys = new Set(args.steps.map((s) => s.to_key));
    const newEdges = args.steps
      .map((st, idx) => {
        const fromId = keyToNodeId.get(st.from_key);
        const toId = keyToNodeId.get(st.to_key);
        if (!fromId || !toId) return null;
        const isRootReactant = !producedKeys.has(st.from_key);
        return {
          id: `edge-ai-${baseTs}-${idx}`,
          reactants: [
            {
              node_id: fromId,
              coeff: 1,
              equiv: 1,
              mass_g: isRootReactant ? (st.start_mass_g ?? 5.0) : null,
              moles_mmol: 0,
              is_limiting: true,
            },
          ],
          products: [
            {
              node_id: toId,
              coeff: 1,
              equiv: 1,
              mass_g: null,
              moles_mmol: 0,
              is_limiting: false,
            },
          ],
          yield_percent: Math.max(1, Math.min(100, st.yield_percent ?? 85)),
          reagents_text: st.reagents,
          mechanism_arrows: [],
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const mergedDoc: CanvasDocument = {
      ...doc,
      title: doc.nodes.length === 0 && args.title ? args.title : doc.title,
      nodes: [...doc.nodes, ...newNodes],
      edges: [...doc.edges, ...newEdges],
    };
    const recomputed = await recomputeCanvasDag(mergedDoc);
    const firstId = newNodes[0]?.id ?? store.activeNodeId;
    useWorkspaceStore.setState((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      activeNodeId: firstId,
      editingNodeId: null,
      statusMessage: `已批准并写入合成路线：新增 ${newNodes.length} 个分子节点与 ${newEdges.length} 条反应边`,
    }));
    void useWorkspaceStore.getState().refreshActive3D();
    return repairs.length > 0
      ? `已写入 ${newNodes.length} 个分子与 ${newEdges.length} 步反应（${repairs.join('；')}）`
      : `已写入 ${newNodes.length} 个分子与 ${newEdges.length} 步反应，投料收率已自动级联计算`;
  }

  if (args.tool === 'connect_reaction_edge') {
    const doc = useWorkspaceStore.getState().doc;
    const fromNode = doc.nodes.find((n) => n.id === args.from_node_id);
    const toNode = doc.nodes.find((n) => n.id === args.to_node_id);
    if (!fromNode || !toNode) {
      throw new Error('未在当前画布找到指定的起止节点 ID');
    }
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: [
        ...doc.edges,
        {
          id: `edge-ai-${Date.now()}`,
          reactants: [
            {
              node_id: fromNode.id,
              coeff: 1,
              equiv: 1,
              mass_g: args.start_mass_g ?? 5.0,
              moles_mmol: 0,
              is_limiting: true,
            },
          ],
          products: [
            {
              node_id: toNode.id,
              coeff: 1,
              equiv: 1,
              mass_g: null,
              moles_mmol: 0,
              is_limiting: false,
            },
          ],
          yield_percent: Math.max(1, Math.min(100, args.yield_percent ?? 85)),
          reagents_text: args.reagents,
          mechanism_arrows: [],
        },
      ],
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    useWorkspaceStore.setState((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      statusMessage: `已批准并建立反应边：「${fromNode.title}」→「${toNode.title}」`,
    }));
    return `已连接「${fromNode.title}」→「${toNode.title}」`;
  }

  if (args.tool === 'update_node_notes') {
    const doc = useWorkspaceStore.getState().doc;
    const target = doc.nodes.find((n) => n.id === args.node_id);
    if (!target) throw new Error(`未找到节点 ${args.node_id}`);
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === args.node_id
          ? {
              ...n,
              title: args.title ?? n.title,
              notes: args.notes ?? n.notes,
            }
          : n
      ),
    };
    useWorkspaceStore.setState((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: nextDoc,
      statusMessage: `已批准并更新节点「${args.title ?? target.title}」信息`,
    }));
    return `已更新节点「${args.title ?? target.title}」`;
  }

  if (args.tool === 'replace_node_structure') {
    const doc = useWorkspaceStore.getState().doc;
    const target = doc.nodes.find((n) => n.id === args.node_id);
    if (!target) throw new Error(`未找到节点 ${args.node_id}`);
    const { graph, repairNote } = await buildAnalyzedGraphFromSmiles(
      args.smiles,
      target.id,
      args.title ?? target.title
    );
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === args.node_id
          ? {
              ...n,
              title: args.title ?? n.title,
              notes: args.notes ?? n.notes,
              graph,
            }
          : n
      ),
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    useWorkspaceStore.setState((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      activeNodeId: target.id,
      statusMessage: `已批准并替换节点「${args.title ?? target.title}」结构（${computeSummary(graph).formula}）`,
    }));
    void useWorkspaceStore.getState().refreshActive3D();
    return repairNote
      ? `已替换节点结构为 ${computeSummary(graph).formula}（${repairNote}）`
      : `已替换节点结构为 ${computeSummary(graph).formula}`;
  }

  throw new Error('未知的画布工具');
}
