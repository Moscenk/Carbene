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
import type {
  CanvasDocument,
  CanvasNode,
  CanvasNodeKind,
  ChemGraph,
  ReactionArrowKind,
} from './types';
import { applyAutoLayoutToNodes } from '../canvas/canvasAutoLayout';
import { MECHANISM_VISUAL_ATLAS } from './mechanismVisualAtlas';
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
  | 'replace_node_structure'
  | 'remove_canvas_nodes'
  | 'set_reaction_conditions'
  | 'run_reaction_prediction'
  | 'optimize_canvas_nodes'
  | 'open_workspace_panel';

export interface RouteNodeDraft {
  key: string;
  title: string;
  smiles: string;
  notes?: string;
  kind?: CanvasNodeKind;
  spin_label?: string;
}

export interface RouteStepDraft {
  from_keys: string[];
  to_keys: string[];
  reagents: string;
  yield_percent?: number;
  start_mass_g?: number;
  arrow_kind?: ReactionArrowKind;
  step_label?: string;
  mechanism_atlas_id?: string;
}

export type CanvasToolArgs =
  | {
      tool: 'add_molecule_node';
      title: string;
      smiles: string;
      notes?: string;
      kind?: CanvasNodeKind;
      spin_label?: string;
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
      from_node_ids: string[];
      to_node_ids: string[];
      reagents: string;
      yield_percent?: number;
      start_mass_g?: number;
      arrow_kind?: ReactionArrowKind;
      step_label?: string;
      mechanism_atlas_id?: string;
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
    }
  | {
      tool: 'remove_canvas_nodes';
      node_ids?: string[];
      clear_all?: boolean;
    }
  | {
      tool: 'set_reaction_conditions';
      temp_k?: number;
      pressure_atm?: number;
      solvent?: string;
    }
  | {
      tool: 'run_reaction_prediction';
      reactant_node_ids?: string[];
    }
  | {
      tool: 'optimize_canvas_nodes';
      node_ids?: string[];
      mode: '2d_layout' | '3d_conformer';
    }
  | {
      tool: 'open_workspace_panel';
      panel:
        | '3d_inspector'
        | 'stoich_bar'
        | 'quantum_lab'
        | 'phase_diagram'
        | 'crystal_lab'
        | 'isomer_explorer'
        | 'macro_lab'
        | 'periodic_table'
        | 'encyclopedia'
        | 'retrosynthesis';
      node_id?: string;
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

export const VALID_MECHANISM_ATLAS_IDS = MECHANISM_VISUAL_ATLAS.map((m) => m.id);

export const CANVAS_AI_TOOLS: AiToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'add_molecule_node',
      description:
        '向化学画布新增一个分子/中间体/过渡态/无机物节点（需经用户人工批准后才会实际写入画布）。支持教材级方括号 [⋯] / [⋯]‡ 与自旋标签标注。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '分子节点标题（如：阿司匹林、二氯卡宾、三氯甲基阴离子）' },
          smiles: { type: 'string', description: '规范 SMILES 字符串（如 CC(=O)Oc1ccccc1C(=O)O 或 Cl[C]Cl）' },
          notes: { type: 'string', description: '可选的实验备注、机理提示或理化说明' },
          kind: {
            type: 'string',
            enum: ['molecule', 'intermediate', 'transition_state', 'reagent'],
            description: '节点类型：molecule=普通物质，intermediate=反应中间体([⋯]方括号)，transition_state=过渡态([⋯]‡)，reagent=显式共反应物',
          },
          spin_label: {
            type: 'string',
            description: '可选电子/自旋态徽标（如：单线态 ↑↓、三线态 ↑↑、1,3-双自由基 ↑↑、自由基 •）',
          },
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
        '向画布一次性提议写入一条完整的多步反应/机理路线（支持多反应物 A + B ⟶ [中间体] ⟶ C + D、可逆箭头 ⇌、自旋标签、绑定内置教材机理图谱，并自动分层排版，需用户人工批准后写入）。优先把核心参与反应物写成独立节点并用 from_keys 数组相连，而不是全部压缩进 reagents 文本。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '路线标题（如：单线态卡宾环丙烷化路线）' },
          nodes: {
            type: 'array',
            description: '路线中涉及的所有物质、共反应物、中间体与产物节点',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string', description: '本路线内唯一短标识（如 n1, n2, n3）' },
                title: { type: 'string', description: '节点名称' },
                smiles: { type: 'string', description: '规范 SMILES' },
                notes: { type: 'string', description: '可选备注' },
                kind: {
                  type: 'string',
                  enum: ['molecule', 'intermediate', 'transition_state', 'reagent'],
                  description: '节点类型（intermediate 显示 [⋯]，transition_state 显示 [⋯]‡）',
                },
                spin_label: {
                  type: 'string',
                  description: '可选电子/自旋态标签（如：单线态 ↑↓、三线态 ↑↑、双自由基 ↑↑）',
                },
              },
              required: ['key', 'title', 'smiles'],
            },
          },
          steps: {
            type: 'array',
            description: '串联节点的反应步骤（支持多反应物 from_keys 数组与多产物 to_keys 数组自动显示 "+" 号）',
            items: {
              type: 'object',
              properties: {
                from_keys: {
                  type: 'array',
                  items: { type: 'string' },
                  description: '反应物节点 key 列表（推荐，如 ["n1", "n2"] 表示 n1 + n2 共反应）',
                },
                to_keys: {
                  type: 'array',
                  items: { type: 'string' },
                  description: '产物/中间体节点 key 列表（推荐，如 ["n3", "n4"] 表示生成 n3 + n4）',
                },
                from_key: { type: 'string', description: '单反应物兼容写法（等同 from_keys: [from_key]）' },
                to_key: { type: 'string', description: '单产物兼容写法（等同 to_keys: [to_key]）' },
                reagents: { type: 'string', description: '催化剂/溶剂/温度等反应条件（如 H₂O, 25 °C 或 hν / 敏化剂）' },
                step_label: { type: 'string', description: '可选步骤机理简述（如：协同 2e 环丙烷化）' },
                arrow_kind: {
                  type: 'string',
                  enum: ['forward', 'equilibrium', 'resonance', 'retrosynthesis'],
                  description: '反应箭头类型：forward(→)、equilibrium(⇌)、resonance(↔)、retrosynthesis(⇒)',
                },
                mechanism_atlas_id: {
                  type: 'string',
                  enum: [...VALID_MECHANISM_ATLAS_IDS],
                  description: '可选绑定内置 25 套教材级分步机理图谱 ID 之一',
                },
                yield_percent: { type: 'number', description: '单步预估收率 (1-100)' },
                start_mass_g: { type: 'number', description: '仅起始步可选填初始投料质量 (g)' },
              },
              required: ['reagents'],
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
        '在画布上已有分子节点之间建立反应箭头连线（支持多反应物 from_node_ids 与多产物 to_node_ids、可逆箭头与图谱绑定，并自动重排，需用户人工批准后生效）。请使用系统上下文中提供的真实 node_id。',
      parameters: {
        type: 'object',
        properties: {
          from_node_ids: {
            type: 'array',
            items: { type: 'string' },
            description: '反应物节点 ID 列表（多反应物自动显示 "+" 号）',
          },
          to_node_ids: {
            type: 'array',
            items: { type: 'string' },
            description: '产物节点 ID 列表（多产物自动显示 "+" 号）',
          },
          from_node_id: { type: 'string', description: '单反应物兼容写法' },
          to_node_id: { type: 'string', description: '单产物兼容写法' },
          reagents: { type: 'string', description: '试剂与反应条件文本' },
          step_label: { type: 'string', description: '可选步骤简述' },
          arrow_kind: {
            type: 'string',
            enum: ['forward', 'equilibrium', 'resonance', 'retrosynthesis'],
            description: '箭头类型：forward / equilibrium / resonance / retrosynthesis',
          },
          mechanism_atlas_id: {
            type: 'string',
            enum: [...VALID_MECHANISM_ATLAS_IDS],
            description: '可选绑定内置教材分步机理图谱 ID',
          },
          yield_percent: { type: 'number', description: '收率百分比 (1-100)，默认 85' },
          start_mass_g: { type: 'number', description: '可选反应物投料克数 (g)，默认 5.0' },
        },
        required: ['reagents'],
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
  {
    type: 'function',
    function: {
      name: 'remove_canvas_nodes',
      description: '从画布中删除指定的分子节点，或清空整个画布。',
      parameters: {
        type: 'object',
        properties: {
          node_ids: {
            type: 'array',
            items: { type: 'string' },
            description: '要删除的节点 ID 列表',
          },
          clear_all: {
            type: 'boolean',
            description: '若为 true 则清空画布上的全部节点与反应边',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_reaction_conditions',
      description: '设置画布的反应环境条件（温度 K 或 ℃、压力 atm、反应溶剂/介质），用于后续反应推演与实时相态更新。',
      parameters: {
        type: 'object',
        properties: {
          temp_k: { type: 'number', description: '反应温度（开尔文 K，例如 298、373、500）' },
          temp_c: { type: 'number', description: '反应温度（摄氏度 °C，若提供将自动换算为 K）' },
          pressure_atm: { type: 'number', description: '体系压力（atm，默认 1）' },
          solvent: {
            type: 'string',
            enum: ['water', 'neat', 'ethanol', 'methanol', 'dmso', 'dmf', 'thf', 'dcm', 'toluene', 'acetonitrile', 'acidic', 'basic'],
            description: '反应介质/溶剂',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_reaction_prediction',
      description: '对画布上指定的反应物节点（或当前画布全部节点）立即运行 Carbene 确定性反应推演引擎，生成产物、配平方程式、热力学 ΔG 与分步机理。',
      parameters: {
        type: 'object',
        properties: {
          reactant_node_ids: {
            type: 'array',
            items: { type: 'string' },
            description: '参与反应的节点 ID 列表；留空则使用当前画布中的全部节点',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'optimize_canvas_nodes',
      description: '对画布执行自动 2D 排版整理（2d_layout），或对指定/激活分子触发 3D 构象优化（3d_conformer）。',
      parameters: {
        type: 'object',
        properties: {
          mode: {
            type: 'string',
            enum: ['2d_layout', '3d_conformer'],
            description: '2d_layout=画布自动排版整理；3d_conformer=3D 构象优化',
          },
          node_ids: {
            type: 'array',
            items: { type: 'string' },
            description: '可选目标节点 ID 列表（用于 3d_conformer）',
          },
        },
        required: ['mode'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_workspace_panel',
      description: '按需打开 Carbene 的专业视图或工具面板（如 3D 分子检查器、实验计算、量子实验室、相图、晶体、异构、宏观实验台、周期表、百科、逆合成），并可指定聚焦的分子节点。',
      parameters: {
        type: 'object',
        properties: {
          panel: {
            type: 'string',
            enum: [
              '3d_inspector',
              'stoich_bar',
              'quantum_lab',
              'phase_diagram',
              'crystal_lab',
              'isomer_explorer',
              'macro_lab',
              'periodic_table',
              'encyclopedia',
              'retrosynthesis',
            ],
            description: '要打开的面板或工具窗口',
          },
          node_id: {
            type: 'string',
            description: '可选要聚焦的分子节点 ID',
          },
        },
        required: ['panel'],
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

function asOptionalNodeKind(v: unknown): CanvasNodeKind | undefined {
  if (v === 'molecule' || v === 'intermediate' || v === 'transition_state' || v === 'reagent') {
    return v;
  }
  return undefined;
}

function asOptionalArrowKind(v: unknown): ReactionArrowKind | undefined {
  if (v === 'forward' || v === 'equilibrium' || v === 'resonance' || v === 'retrosynthesis') {
    return v;
  }
  return undefined;
}

function asStringList(arrVal: unknown, singleVal?: unknown, altSingleVal?: unknown): string[] {
  const out: string[] = [];
  const push = (s: string) => {
    const t = s.trim();
    if (t && !out.includes(t)) out.push(t);
  };
  if (Array.isArray(arrVal)) {
    for (const item of arrVal) {
      if (typeof item === 'string') push(item);
    }
  }
  if (typeof singleVal === 'string') push(singleVal);
  if (typeof altSingleVal === 'string') push(altSingleVal);
  return out;
}

function arrowKindGlyph(kind?: ReactionArrowKind): string {
  if (kind === 'equilibrium') return '⇌';
  if (kind === 'resonance') return '↔';
  if (kind === 'retrosynthesis') return '⇒';
  return '→';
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
    const kind = asOptionalNodeKind(rawObj.kind);
    const spin_label = asNonEmptyString(rawObj.spin_label ?? rawObj.spinLabel) || undefined;
    const x = asOptionalNumber(rawObj.x);
    const y = asOptionalNumber(rawObj.y);
    const displayTitle = title || smiles;
    const details = [`SMILES: ${smiles}`];
    if (kind && kind !== 'molecule') details.push(`类型: ${kind}`);
    if (spin_label) details.push(`电子/自旋态: ${spin_label}`);
    if (notes) details.push(`备注: ${notes}`);
    return {
      id: rawId,
      name,
      label: '新增分子节点',
      summary: `写入「${displayTitle}」到画布`,
      details,
      args: { tool: 'add_molecule_node', title: displayTitle, smiles, notes, kind, spin_label, x, y },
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
          kind: asOptionalNodeKind(o.kind),
          spin_label: asNonEmptyString(o.spin_label ?? o.spinLabel) || undefined,
        };
      })
      .filter((x): x is RouteNodeDraft => x !== null);
    if (nodes.length === 0) return null;

    const validKeys = new Set(nodes.map((n) => n.key));
    const steps: RouteStepDraft[] = rawSteps
      .map((item): RouteStepDraft | null => {
        if (!item || typeof item !== 'object') return null;
        const o = item as Record<string, unknown>;
        const from_keys = asStringList(o.from_keys ?? o.fromKeys, o.from_key, o.from).filter((k) =>
          validKeys.has(k)
        );
        const to_keys = asStringList(o.to_keys ?? o.toKeys, o.to_key, o.to).filter((k) =>
          validKeys.has(k)
        );
        if (from_keys.length === 0 || to_keys.length === 0) return null;
        if (from_keys.length === 1 && to_keys.length === 1 && from_keys[0] === to_keys[0]) return null;
        const rawAtlas = asNonEmptyString(o.mechanism_atlas_id ?? o.mechanismAtlasId);
        const mechanism_atlas_id = (VALID_MECHANISM_ATLAS_IDS as readonly string[]).includes(rawAtlas)
          ? rawAtlas
          : undefined;
        return {
          from_keys,
          to_keys,
          reagents: asNonEmptyString(o.reagents) || '反应条件待定',
          yield_percent: asOptionalNumber(o.yield_percent),
          start_mass_g: asOptionalNumber(o.start_mass_g),
          arrow_kind: asOptionalArrowKind(o.arrow_kind ?? o.arrowKind),
          step_label: asNonEmptyString(o.step_label ?? o.stepLabel) || undefined,
          mechanism_atlas_id,
        };
      })
      .filter((x): x is RouteStepDraft => x !== null);

    const nodeMap = new Map(nodes.map((n) => [n.key, n]));
    const details: string[] = [
      ...nodes.map((n) => {
        const tag =
          n.kind === 'transition_state'
            ? '[过渡态‡] '
            : n.kind === 'intermediate'
              ? '[中间体] '
              : '';
        const spin = n.spin_label ? ` (${n.spin_label})` : '';
        return `分子 [${n.key}] ${tag}${n.title}${spin} · ${n.smiles}`;
      }),
      ...steps.map((s) => {
        const fromNames = s.from_keys.map((k) => nodeMap.get(k)?.title ?? k).join(' + ');
        const toNames = s.to_keys.map((k) => nodeMap.get(k)?.title ?? k).join(' + ');
        const yText = s.yield_percent !== undefined ? ` (${s.yield_percent}%)` : '';
        const atlasText = s.mechanism_atlas_id ? ` [图谱:${s.mechanism_atlas_id}]` : '';
        return `反应：${fromNames} —[${s.reagents}${yText}]${arrowKindGlyph(s.arrow_kind)} ${toNames}${atlasText}`;
      }),
    ];
    return {
      id: rawId,
      name,
      label: '写入多步合成/机理路线',
      summary: routeTitle
        ? `写入「${routeTitle}」（${nodes.length} 个物质，${steps.length} 步反应，自动排版）`
        : `写入 ${nodes.length} 个物质节点与 ${steps.length} 条反应边（自动排版）`,
      details,
      args: { tool: 'add_reaction_route', title: routeTitle, nodes, steps },
      status: 'pending',
    };
  }

  if (name === 'connect_reaction_edge') {
    const from_node_ids = asStringList(
      rawObj.from_node_ids ?? rawObj.fromNodeIds,
      rawObj.from_node_id,
      rawObj.from
    );
    const to_node_ids = asStringList(
      rawObj.to_node_ids ?? rawObj.toNodeIds,
      rawObj.to_node_id,
      rawObj.to
    );
    const reagents = asNonEmptyString(rawObj.reagents);
    if (from_node_ids.length === 0 || to_node_ids.length === 0) return null;
    if (
      from_node_ids.length === 1 &&
      to_node_ids.length === 1 &&
      from_node_ids[0] === to_node_ids[0]
    ) {
      return null;
    }
    const yield_percent = asOptionalNumber(rawObj.yield_percent);
    const start_mass_g = asOptionalNumber(rawObj.start_mass_g);
    const arrow_kind = asOptionalArrowKind(rawObj.arrow_kind ?? rawObj.arrowKind);
    const step_label = asNonEmptyString(rawObj.step_label ?? rawObj.stepLabel) || undefined;
    const rawAtlas = asNonEmptyString(rawObj.mechanism_atlas_id ?? rawObj.mechanismAtlasId);
    const mechanism_atlas_id = (VALID_MECHANISM_ATLAS_IDS as readonly string[]).includes(rawAtlas)
      ? rawAtlas
      : undefined;
    return {
      id: rawId,
      name,
      label: '建立反应连线',
      summary: `连接 ${from_node_ids.join(' + ')} ${arrowKindGlyph(arrow_kind)} ${to_node_ids.join(' + ')}`,
      details: [
        `试剂/条件：${reagents || '待填写'}`,
        ...(step_label ? [`步骤说明：${step_label}`] : []),
        ...(mechanism_atlas_id ? [`绑定机理图谱：${mechanism_atlas_id}`] : []),
        ...(yield_percent !== undefined ? [`收率：${yield_percent}%`] : []),
      ],
      args: {
        tool: 'connect_reaction_edge',
        from_node_ids,
        to_node_ids,
        reagents,
        yield_percent,
        start_mass_g,
        arrow_kind,
        step_label,
        mechanism_atlas_id,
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

  if (name === 'remove_canvas_nodes') {
    const clear_all = Boolean(rawObj.clear_all);
    const node_ids = asStringList(rawObj.node_ids, rawObj.node_id);
    if (!clear_all && node_ids.length === 0) return null;
    return {
      id: rawId,
      name,
      label: clear_all ? '清空画布' : '删除画布节点',
      summary: clear_all ? '清空画布上的全部节点与反应边' : `删除 ${node_ids.length} 个画布节点`,
      details: clear_all ? ['操作范围：全部节点与反应连线'] : [`目标节点：${node_ids.join(', ')}`],
      args: { tool: 'remove_canvas_nodes', node_ids, clear_all },
      status: 'pending',
    };
  }

  if (name === 'set_reaction_conditions') {
    const rawTempK = asOptionalNumber(rawObj.temp_k);
    const rawTempC = asOptionalNumber(rawObj.temp_c);
    const temp_k = rawTempK ?? (rawTempC !== undefined ? Number((rawTempC + 273.15).toFixed(2)) : undefined);
    const pressure_atm = asOptionalNumber(rawObj.pressure_atm);
    const solvent = asNonEmptyString(rawObj.solvent) || undefined;
    if (temp_k === undefined && pressure_atm === undefined && !solvent) return null;
    const details: string[] = [];
    if (temp_k !== undefined) details.push(`温度：${temp_k} K (${(temp_k - 273.15).toFixed(1)} °C)`);
    if (pressure_atm !== undefined) details.push(`压力：${pressure_atm} atm`);
    if (solvent) details.push(`溶剂：${solvent}`);
    return {
      id: rawId,
      name,
      label: '设置反应条件',
      summary: `更新反应环境（${details.join(' · ')}）`,
      details,
      args: { tool: 'set_reaction_conditions', temp_k, pressure_atm, solvent },
      status: 'pending',
    };
  }

  if (name === 'run_reaction_prediction') {
    const reactant_node_ids = asStringList(rawObj.reactant_node_ids, rawObj.node_id);
    return {
      id: rawId,
      name,
      label: '运行反应推演',
      summary:
        reactant_node_ids.length > 0
          ? `对 ${reactant_node_ids.length} 个指定节点运行反应推演`
          : '对当前画布全部物质运行反应推演',
      details: reactant_node_ids.length > 0 ? [`反应物节点：${reactant_node_ids.join(', ')}`] : ['自动选取当前画布全部节点'],
      args: { tool: 'run_reaction_prediction', reactant_node_ids },
      status: 'pending',
    };
  }

  if (name === 'optimize_canvas_nodes') {
    const mode = rawObj.mode === '3d_conformer' ? '3d_conformer' : '2d_layout';
    const node_ids = asStringList(rawObj.node_ids, rawObj.node_id);
    return {
      id: rawId,
      name,
      label: mode === '3d_conformer' ? '3D 构象优化' : '2D 画布自动排版',
      summary: mode === '3d_conformer' ? '对目标分子执行 3D 构象优化' : '自动整理并重排画布节点布局',
      details: node_ids.length > 0 ? [`目标节点：${node_ids.join(', ')}`] : ['作用于当前激活/全部画布节点'],
      args: { tool: 'optimize_canvas_nodes', node_ids, mode },
      status: 'pending',
    };
  }

  if (name === 'open_workspace_panel') {
    const panel = asNonEmptyString(rawObj.panel) as
      | '3d_inspector'
      | 'stoich_bar'
      | 'quantum_lab'
      | 'phase_diagram'
      | 'crystal_lab'
      | 'isomer_explorer'
      | 'macro_lab'
      | 'periodic_table'
      | 'encyclopedia'
      | 'retrosynthesis';
    const validPanels = new Set([
      '3d_inspector',
      'stoich_bar',
      'quantum_lab',
      'phase_diagram',
      'crystal_lab',
      'isomer_explorer',
      'macro_lab',
      'periodic_table',
      'encyclopedia',
      'retrosynthesis',
    ]);
    if (!validPanels.has(panel)) return null;
    const node_id = asNonEmptyString(rawObj.node_id) || undefined;
    return {
      id: rawId,
      name,
      label: '打开工作台面板',
      summary: `打开面板「${panel}」${node_id ? `并聚焦节点 ${node_id}` : ''}`,
      details: [`目标面板：${panel}`, ...(node_id ? [`聚焦节点：${node_id}`] : [])],
      args: { tool: 'open_workspace_panel', panel, node_id },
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
      kind: args.kind,
      spin_label: args.spin_label,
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
        kind: item.kind,
        spin_label: item.spin_label,
        graph,
        notes: item.notes || `由 AI 副驾驶路线提议并经人工批准写入（SMILES: ${resolvedSmiles}）`,
      });
    }

    const producedKeys = new Set(args.steps.flatMap((s) => s.to_keys));
    const newEdges = args.steps
      .map((st, idx) => {
        const reactantIds = st.from_keys
          .map((k) => ({ key: k, id: keyToNodeId.get(k) }))
          .filter((x): x is { key: string; id: string } => Boolean(x.id));
        const productIds = st.to_keys
          .map((k) => keyToNodeId.get(k))
          .filter((id): id is string => Boolean(id));
        if (reactantIds.length === 0 || productIds.length === 0) return null;
        return {
          id: `edge-ai-${baseTs}-${idx}`,
          reactants: reactantIds.map((r, rIdx) => {
            const isRootReactant = !producedKeys.has(r.key);
            return {
              node_id: r.id,
              coeff: 1,
              equiv: 1,
              mass_g: rIdx === 0 && isRootReactant ? (st.start_mass_g ?? 5.0) : null,
              moles_mmol: 0,
              is_limiting: rIdx === 0,
            };
          }),
          products: productIds.map((pid) => ({
            node_id: pid,
            coeff: 1,
            equiv: 1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: false,
          })),
          yield_percent: Math.max(1, Math.min(100, st.yield_percent ?? 85)),
          reagents_text: st.reagents,
          arrow_kind: st.arrow_kind ?? 'forward',
          step_label: st.step_label,
          mechanism_atlas_id: st.mechanism_atlas_id,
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
    mergedDoc.nodes = applyAutoLayoutToNodes(mergedDoc);
    const recomputed = await recomputeCanvasDag(mergedDoc);
    const firstId = newNodes[0]?.id ?? store.activeNodeId;
    useWorkspaceStore.setState((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      activeNodeId: firstId,
      editingNodeId: null,
      statusMessage: `已批准并写入合成路线：新增 ${newNodes.length} 个物质节点与 ${newEdges.length} 条反应边（已自动排版）`,
    }));
    void useWorkspaceStore.getState().refreshActive3D();
    return repairs.length > 0
      ? `已写入 ${newNodes.length} 个物质与 ${newEdges.length} 步反应并自动排版（${repairs.join('；')}）`
      : `已写入 ${newNodes.length} 个物质与 ${newEdges.length} 步反应，已完成自动排版与投料级联计算`;
  }

  if (args.tool === 'connect_reaction_edge') {
    const doc = useWorkspaceStore.getState().doc;
    const fromNodes = args.from_node_ids
      .map((id) => doc.nodes.find((n) => n.id === id))
      .filter((n): n is CanvasNode => Boolean(n));
    const toNodes = args.to_node_ids
      .map((id) => doc.nodes.find((n) => n.id === id))
      .filter((n): n is CanvasNode => Boolean(n));
    if (fromNodes.length === 0 || toNodes.length === 0) {
      throw new Error('未在当前画布找到指定的起止节点 ID');
    }
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: [
        ...doc.edges,
        {
          id: `edge-ai-${Date.now()}`,
          reactants: fromNodes.map((fn, idx) => ({
            node_id: fn.id,
            coeff: 1,
            equiv: 1,
            mass_g: idx === 0 ? (args.start_mass_g ?? 5.0) : null,
            moles_mmol: 0,
            is_limiting: idx === 0,
          })),
          products: toNodes.map((tn) => ({
            node_id: tn.id,
            coeff: 1,
            equiv: 1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: false,
          })),
          yield_percent: Math.max(1, Math.min(100, args.yield_percent ?? 85)),
          reagents_text: args.reagents,
          arrow_kind: args.arrow_kind ?? 'forward',
          step_label: args.step_label,
          mechanism_atlas_id: args.mechanism_atlas_id,
          mechanism_arrows: [],
        },
      ],
    };
    nextDoc.nodes = applyAutoLayoutToNodes(nextDoc);
    const recomputed = await recomputeCanvasDag(nextDoc);
    const fromLabel = fromNodes.map((n) => n.title).join(' + ');
    const toLabel = toNodes.map((n) => n.title).join(' + ');
    useWorkspaceStore.setState((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      statusMessage: `已批准并建立反应边：「${fromLabel}」${arrowKindGlyph(args.arrow_kind)}「${toLabel}」`,
    }));
    return `已连接「${fromLabel}」${arrowKindGlyph(args.arrow_kind)}「${toLabel}」并自动重排`;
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

  if (args.tool === 'remove_canvas_nodes') {
    const st = useWorkspaceStore.getState();
    if (args.clear_all) {
      const count = st.doc.nodes.length;
      st.clearCanvas();
      st.flashStatusLight('success', '已清空');
      return `已清空画布（移除 ${count} 个节点）`;
    }
    const ids = args.node_ids ?? [];
    for (const nid of ids) {
      st.deleteNode(nid);
    }
    st.flashStatusLight('success', '已删除');
    return `已删除 ${ids.length} 个画布节点`;
  }

  if (args.tool === 'set_reaction_conditions') {
    const st = useWorkspaceStore.getState();
    const patch: Record<string, unknown> = {};
    if (args.temp_k !== undefined) patch.tempK = Math.max(10, Math.min(5000, args.temp_k));
    if (args.pressure_atm !== undefined) patch.pressureAtm = Math.max(0.001, Math.min(1000, args.pressure_atm));
    if (args.solvent) patch.solvent = args.solvent;
    st.setSandboxConditions(patch as Parameters<typeof st.setSandboxConditions>[0]);
    st.flashStatusLight('success', '条件已更新');
    return `已更新反应条件（${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(', ')}）`;
  }

  if (args.tool === 'run_reaction_prediction') {
    const st = useWorkspaceStore.getState();
    const targetIds =
      args.reactant_node_ids && args.reactant_node_ids.length > 0
        ? args.reactant_node_ids
        : st.doc.nodes.map((n) => n.id);
    if (targetIds.length === 0) {
      throw new Error('当前画布没有可参与反应推演的物质节点');
    }
    await st.deduceSandboxReactionOnCanvas(targetIds);
    const report = useWorkspaceStore.getState().lastSandboxReport;
    st.flashStatusLight('success', '推演完成');
    return report
      ? `已完成反应推演：${report.title || report.summary || '已生成反应报告与产物'}`
      : `已对 ${targetIds.length} 个节点触发反应推演`;
  }

  if (args.tool === 'optimize_canvas_nodes') {
    const st = useWorkspaceStore.getState();
    if (args.mode === '2d_layout') {
      st.autoLayoutCanvas();
      st.flashStatusLight('success', '已排版');
      return '已完成画布 2D 自动排版整理';
    }
    const targetId = args.node_ids?.[0] || st.activeNodeId || st.doc.nodes[0]?.id;
    if (!targetId) throw new Error('当前画布无分子可执行 3D 构象优化');
    st.selectNode(targetId);
    await st.refreshActive3D();
    st.flashStatusLight('success', '3D 已优化');
    return `已触发节点 ${targetId} 的 3D 构象优化`;
  }

  if (args.tool === 'open_workspace_panel') {
    const st = useWorkspaceStore.getState();
    if (args.node_id) st.selectNode(args.node_id);
    switch (args.panel) {
      case '3d_inspector':
        st.setInspectorTab('3d');
        break;
      case 'stoich_bar':
        if (!st.showStoichBar) st.toggleStoichBar();
        break;
      case 'quantum_lab':
        st.openQuantumModal('mo');
        break;
      case 'phase_diagram':
        st.setShowPhaseModal(true);
        break;
      case 'crystal_lab':
        st.setShowCrystalModal(true);
        break;
      case 'isomer_explorer':
        st.setShowIsomerModal(true);
        break;
      case 'macro_lab':
        st.setShowMacroLabModal(true, args.node_id ? [args.node_id] : null);
        break;
      case 'periodic_table':
        st.setShowPeriodicModal(true);
        break;
      case 'encyclopedia':
        st.setShowEncyclopediaModal(true);
        break;
      case 'retrosynthesis':
        st.setShowRetroModal(true);
        break;
    }
    return `已打开工作台面板「${args.panel}」`;
  }

  throw new Error('未知的画布工具');
}
