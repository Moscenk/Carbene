import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Cpu,
  Eraser,
  HardDrive,
  ListPlus,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  CANVAS_AI_TOOLS,
  executeCanvasToolProposal,
  parseCanvasToolProposals,
  stripToolFencesForDisplay,
  type CanvasToolProposal,
} from '../kernel/aiCanvasTools';
import {
  executeReadOnlyChemTool,
  isReadOnlyChemTool,
  READONLY_CHEM_AI_TOOLS,
} from '../kernel/aiReadOnlyTools';
import { getAllChemSkills, type ChemSkillDefinition } from '../kernel/chemSkills';
import { generateOfflineIupacName } from '../kernel/iupacEngine';
import { splitThinkTags } from '../kernel/thinkTags';
import { fetchAiModels, streamAiChat, type AiToolCall } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
import { formatDisplayFormulaSubscript } from '../kernel/physicalStateEngine';
import { solveHuckelMO } from '../kernel/quantumEngine';
import { analyzeReactionEdge } from '../kernel/reactionKnowledgeBase';
import { predictSpectroscopy } from '../kernel/spectroscopyEngine';
import type { ChemGraph } from '../kernel/types';
import type { OclChemAnalysisResult } from '../services/oclWorkerClient';
import {
  useWorkspaceStore,
  type CustomAiPresetItem,
  type SavedEndpointSnapshot,
} from '../store/useWorkspaceStore';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** 思维链原文（来自 reasoning_content / reasoning / thinking 等字段） */
  reasoning?: string;
  /** 该条消息的思考过程是否展开（默认展开，回答开始后自动折叠） */
  reasoningOpen?: boolean;
  /** 本条消息是否来自外部大模型（内置模型）而非离线确定性诊断 */
  fromModel?: boolean;
  toolProposals?: CanvasToolProposal[];
  /** 已自动执行的只读化学知识库工具调用轨迹 */
  toolTraces?: Array<{ badge: string }>;
}

type DeployMode = 'api' | 'local';

interface ProviderPreset {
  id: string;
  label: string;
  tag: string;
  deployMode: DeployMode;
  baseUrl: string;
  model: string;
  /** 允许用户在该预设内切换 API 部署 / 本地部署双模式 */
  dualMode?: boolean;
  userAdded?: boolean;
}

/** 4 个内置模型源预设（Gemini 官方 / DeepSeek 官方 / Qwen 本地 / 用户自定义），并支持用户自由新增双模式预设 */
const BUILTIN_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Gemini 官方',
    tag: '官方 API',
    deployMode: 'api',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'hydrogen',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek 官方',
    tag: '官方 API',
    deployMode: 'api',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-flash',
  },
  {
    id: 'qwen-local',
    label: 'Qwen 本地',
    tag: '本地免 Key',
    deployMode: 'local',
    baseUrl: 'http://localhost:11434/v1',
    model: '',
  },
  {
    id: 'custom',
    label: '用户自定义',
    tag: 'API / 本地',
    deployMode: 'api',
    baseUrl: '',
    model: '',
    dualMode: true,
  },
];

const SHOW_REASONING_KEY = 'carbene_ai_show_reasoning';
const AUTO_APPLY_TOOLS_KEY = 'carbene_ai_auto_apply_tools';
const CUSTOM_PRESETS_KEY = 'carbene_ai_custom_presets';
const SAVED_MODELS_KEY = 'carbene_ai_saved_models';
const SAVED_ENDPOINTS_KEY = 'carbene_ai_saved_endpoints';

function toProviderPreset(item: CustomAiPresetItem): ProviderPreset {
  const mode: DeployMode = item.deployMode === 'local' ? 'local' : 'api';
  return {
    id: item.id,
    label: item.label,
    tag: mode === 'local' ? '自定义·本地' : '自定义·API',
    deployMode: mode,
    baseUrl: item.baseUrl || '',
    model: item.model || '',
    dualMode: true,
    userAdded: true,
  };
}

function loadCustomPresets(): ProviderPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.id === 'string' && typeof x.label === 'string')
      .map((x) =>
        toProviderPreset({
          id: String(x.id),
          label: String(x.label),
          deployMode: x.deployMode === 'local' || x.keyFree ? 'local' : 'api',
          baseUrl: String(x.baseUrl || ''),
          model: String(x.model || ''),
        })
      );
  } catch {
    return [];
  }
}

function loadSavedModelsMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(SAVED_MODELS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        out[k] = Array.from(
          new Set(v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0))
        );
      }
    }
    return out;
  } catch {
    return {};
  }
}

function serializeCustomPresets(list: ProviderPreset[]): CustomAiPresetItem[] {
  return list.map((p) => ({
    id: p.id,
    label: p.label,
    deployMode: p.deployMode,
    baseUrl: p.baseUrl,
    model: p.model,
  }));
}

function saveCustomPresetsLocal(list: ProviderPreset[]) {
  try {
    localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(serializeCustomPresets(list)));
  } catch {
    // ignore storage errors
  }
}

function saveModelsMapLocal(map: Record<string, string[]>) {
  try {
    localStorage.setItem(SAVED_MODELS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function loadSavedEndpointsMap(): Record<string, SavedEndpointSnapshot> {
  try {
    const raw = localStorage.getItem(SAVED_ENDPOINTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, SavedEndpointSnapshot> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        const obj = v as Partial<SavedEndpointSnapshot>;
        if (typeof obj.baseUrl === 'string') {
          out[k] = {
            baseUrl: obj.baseUrl,
            model: typeof obj.model === 'string' ? obj.model : '',
            deployMode: obj.deployMode === 'local' ? 'local' : 'api',
          };
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveEndpointsMapLocal(map: Record<string, SavedEndpointSnapshot>) {
  try {
    localStorage.setItem(SAVED_ENDPOINTS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function readStored(key: string, legacyKey?: string): string {
  return localStorage.getItem(key) ?? (legacyKey ? localStorage.getItem(legacyKey) : null) ?? '';
}

function extractSmilesBlocks(text: string): string[] {
  const out: string[] = [];
  const regex = /```smiles\s*([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const s = m[1].trim().split(/\s+/)[0];
    if (s) out.push(s);
  }
  return out;
}

function isLocalhostEndpoint(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url.trim());
}

/** 生成极简结构化确定性化学上下文，同时供本地离线诊断与外部 LLM 注入（显著提升小模型准确率） */
function buildDeterministicChemContext(
  title: string,
  graph: ChemGraph | null,
  ocl: OclChemAnalysisResult | null,
  queryHint = ''
): string {
  if (!graph || graph.atoms.length === 0) {
    return `当前画布未选中含原子的分子节点（节点名：${title}）。`;
  }
  const summary = computeSummary(graph);
  const iupac = generateOfflineIupacName(graph, ocl?.cipAtoms);
  const huckel = solveHuckelMO(graph);
  const spec = predictSpectroscopy(graph, {
    solvent: 'CDCl3',
    diastereotopicIds: ocl?.diastereotopicIds,
    hoseCodes: ocl?.hoseCodes,
  });
  const rxn = analyzeReactionEdge(graph, queryHint, {
    tempK: 298,
    solvent: 'polar_aprotic',
    energyMode: /光|hv|hν|uv/i.test(queryHint) ? 'photochemical' : 'thermal',
  });

  const parts: string[] = [];
  parts.push(
    `• 基础信息：分子式 ${formatDisplayFormulaSubscript(graph)} · MW ${summary.mol_weight.toFixed(2)} · 净电荷 ${summary.net_charge} · HBD/HBA = ${summary.hbd_count}/${summary.hba_count}`
  );
  if (iupac) parts.push(`• 离线命名参考：${iupac}`);
  if (ocl) {
    if (ocl.canonicalSmiles) parts.push(`• Canonical SMILES：${ocl.canonicalSmiles}`);
    const cipText = [
      ...ocl.cipAtoms.map((c) => `#${c.atomId}(${c.label})`),
      ...ocl.cipBonds.map((c) => `双键#${c.bondId}(${c.label})`),
    ];
    parts.push(
      `• 成药/物性：cLogP = ${ocl.cLogP.toFixed(2)} · cLogS = ${ocl.cLogS.toFixed(2)} · TPSA = ${ocl.tpsa.toFixed(1)} Å² · 可旋转键 ${ocl.rotatableBonds}`
    );
    if (cipText.length > 0) parts.push(`• CIP 立体化学：${cipText.join('、')}`);
  }
  if (huckel.hasPiSystem) {
    const topElec = [...huckel.atomMetrics].sort(
      (a, b) => b.fukuiElectrophilicAttack - a.fukuiElectrophilicAttack
    )[0];
    const topNuc = [...huckel.atomMetrics].sort(
      (a, b) => b.fukuiNucleophilicAttack - a.fukuiNucleophilicAttack
    )[0];
    parts.push(
      `• Hückel 前线轨道：${huckel.aromaticityNote}；HOMO–LUMO 能隙 ${huckel.homoLumoGapBeta?.toFixed(2) ?? '—'} |β|`
    );
    if (topElec && topNuc) {
      parts.push(
        `• 反应位点预测：亲电进攻倾向 ${topElec.symbol}#${topElec.atomId} (f⁻=${(topElec.fukuiElectrophilicAttack * 100).toFixed(0)}%)；亲核进攻倾向 ${topNuc.symbol}#${topNuc.atomId} (f⁺=${(topNuc.fukuiNucleophilicAttack * 100).toFixed(0)}%)`
      );
    }
  }
  const topIr = spec.ir.peaks.slice(0, 3).map((p) => `${p.wavenumber} cm⁻¹ (${p.assignment})`);
  const topH = spec.hnmr
    .filter((h) => !h.isSolvent)
    .slice(0, 3)
    .map((h) => `δ ${h.shiftPpm.toFixed(2)} (${h.multiplicity}, ${h.protons}H)`);
  if (topIr.length > 0) parts.push(`• 关键 IR 吸收：${topIr.join('；')}`);
  if (topH.length > 0) parts.push(`• 主要 ¹H NMR：${topH.join('；')}`);

  if (rxn.matches.length > 0) {
    parts.push('• 知识库匹配反应路径：');
    for (const m of rxn.matches.slice(0, 3)) {
      parts.push(
        `  - ${m.entry.nameZh}（分支比约 ${m.branchingPercent.toFixed(0)}%，${m.entry.sourceRef}）：${m.entry.selectivity}`
      );
    }
  } else if (rxn.substrateFeatures.length > 0) {
    parts.push(`• 检出活性官能团：${rxn.substrateFeatures.join('、')}`);
  }
  return parts.join('\n');
}

function buildLocalChemAssistantReply(
  question: string,
  title: string,
  graph: ChemGraph | null,
  ocl: OclChemAnalysisResult | null
): string {
  if (!graph || graph.atoms.length === 0) {
    return [
      '【本地离线化学诊断（零 API Key 模式）】',
      '当前未选中含原子的分子节点。请先在画布中绘制或导入结构。',
      '',
      '提示：点击右上角「模型源」可配置 Gemini / DeepSeek / Qwen 本地或新增自定义模型源。',
    ].join('\n');
  }
  return [
    `【本地离线化学助手 · ${title}】`,
    buildDeterministicChemContext(title, graph, ocl, question),
    '',
    '（当前处于零 API Key 本地确定性模式。如需自由多轮大模型问答，请点右上角「模型源」配置 API 或本地模型。）',
  ].join('\n');
}

export const CopilotDrawer: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const setDocAiChatHistory = useWorkspaceStore((s) => s.setDocAiChatHistory);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const activeOclAnalysis = useWorkspaceStore((s) => s.activeOclAnalysis);
  const persistedAiConfig = useWorkspaceStore((s) => s.aiConfig);
  const setAiConfig = useWorkspaceStore((s) => s.setAiConfig);
  const toggleCopilotDrawer = useWorkspaceStore((s) => s.toggleCopilotDrawer);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);

  const [showSettings, setShowSettings] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(380);
  const resizingSidebarRef = React.useRef<{ startX: number; origW: number } | null>(null);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = resizingSidebarRef.current;
      if (!r) return;
      const maxW = Math.min(700, Math.round(window.innerWidth * 0.6));
      const nextW = Math.max(300, Math.min(maxW, Math.round(r.origW + (r.startX - e.clientX))));
      setSidebarWidth(nextW);
    };
    const onUp = () => {
      resizingSidebarRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);
  const [customPresets, setCustomPresets] = useState<ProviderPreset[]>(() =>
    Array.isArray(persistedAiConfig?.customPresets)
      ? persistedAiConfig.customPresets.map(toProviderPreset)
      : loadCustomPresets()
  );
  const [savedModelsByPreset, setSavedModelsByPreset] = useState<Record<string, string[]>>(() =>
    persistedAiConfig?.savedModelsByPreset
      ? persistedAiConfig.savedModelsByPreset
      : loadSavedModelsMap()
  );
  const [savedEndpointsByPreset, setSavedEndpointsByPreset] = useState<
    Record<string, SavedEndpointSnapshot>
  >(() => {
    const base = loadSavedEndpointsMap();
    if (persistedAiConfig?.savedEndpointsByPreset) {
      return { ...base, ...persistedAiConfig.savedEndpointsByPreset };
    }
    if (persistedAiConfig?.baseUrl) {
      const pid = persistedAiConfig.presetId || 'gemini';
      return {
        ...base,
        [pid]: {
          baseUrl: persistedAiConfig.baseUrl,
          model: persistedAiConfig.model || '',
          deployMode: persistedAiConfig.deployMode === 'local' ? 'local' : 'api',
        },
      };
    }
    return base;
  });
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => persistedAiConfig?.presetId || localStorage.getItem('carbene_ai_preset_id') || 'gemini'
  );
  const [deployMode, setDeployMode] = useState<DeployMode>(() => {
    if (persistedAiConfig) return persistedAiConfig.deployMode === 'local' ? 'local' : 'api';
    return localStorage.getItem('carbene_ai_deploy_mode') === 'local' ? 'local' : 'api';
  });
  const [baseUrl, setBaseUrl] = useState(() => {
    if (persistedAiConfig && typeof persistedAiConfig.baseUrl === 'string') {
      return persistedAiConfig.baseUrl;
    }
    return (
      readStored('carbene_ai_url', 'cs_v3_ai_url') ||
      'https://generativelanguage.googleapis.com/v1beta/openai'
    );
  });
  const [model, setModel] = useState(() => {
    if (persistedAiConfig && typeof persistedAiConfig.model === 'string') {
      return persistedAiConfig.model;
    }
    return readStored('carbene_ai_model', 'cs_v3_ai_model') || 'hydrogen';
  });
  const [apiKey, setApiKey] = useState(() => {
    if (persistedAiConfig && typeof persistedAiConfig.apiKey === 'string') {
      return persistedAiConfig.apiKey;
    }
    return readStored('carbene_ai_key', 'cs_v3_ai_key');
  });
  const [useLocalOnly, setUseLocalOnly] = useState(() => {
    if (persistedAiConfig) return Boolean(persistedAiConfig.useLocalOnly);
    const savedFlag =
      localStorage.getItem('carbene_ai_local_only') ?? localStorage.getItem('cs_v3_ai_local_only');
    const savedKey = readStored('carbene_ai_key', 'cs_v3_ai_key');
    return savedFlag !== 'false' && !savedKey;
  });

  // 远端模型列表拉取状态
  const [fetchingModels, setFetchingModels] = useState(false);
  const [remoteModels, setRemoteModels] = useState<string[] | null>(null);
  const [remoteFetchedUrl, setRemoteFetchedUrl] = useState<string>('');
  const [modelFilter, setModelFilter] = useState('');
  const [modelStatus, setModelStatus] = useState<{ kind: 'info' | 'ok' | 'err'; text: string } | null>(
    null
  );

  // 从便携 data/config.json 自动水合本机 AI 配置（如存在）
  useEffect(() => {
    if (!persistedAiConfig) return;
    const pid = persistedAiConfig.presetId || 'gemini';
    const mode: DeployMode = persistedAiConfig.deployMode === 'local' ? 'local' : 'api';
    setSelectedPresetId(pid);
    setDeployMode(mode);
    setBaseUrl(persistedAiConfig.baseUrl || '');
    setModel(persistedAiConfig.model || '');
    setApiKey(persistedAiConfig.apiKey || '');
    setUseLocalOnly(Boolean(persistedAiConfig.useLocalOnly));
    if (Array.isArray(persistedAiConfig.customPresets)) {
      setCustomPresets(persistedAiConfig.customPresets.map(toProviderPreset));
    }
    if (persistedAiConfig.savedModelsByPreset) {
      setSavedModelsByPreset(persistedAiConfig.savedModelsByPreset);
    }
    setSavedEndpointsByPreset((prev) => {
      const merged: Record<string, SavedEndpointSnapshot> = {
        ...prev,
        ...(persistedAiConfig.savedEndpointsByPreset || {}),
      };
      if (persistedAiConfig.baseUrl) {
        merged[pid] = {
          baseUrl: persistedAiConfig.baseUrl,
          model: persistedAiConfig.model || '',
          deployMode: mode,
        };
      }
      return merged;
    });
  }, [persistedAiConfig]);

  // 新增自定义预设表单（支持 API 部署 / 本地部署双模式）
  const [addingPreset, setAddingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetMode, setNewPresetMode] = useState<DeployMode>('api');
  const [newPresetUrl, setNewPresetUrl] = useState('');
  const [newPresetModel, setNewPresetModel] = useState('');

  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>(() =>
    (doc.aiChatHistory ?? []).map((m) => ({
      id: m.id,
      role: m.role,
      content: m.text,
      fromModel: m.role === 'assistant',
    }))
  );
  const hydratedDocIdRef = React.useRef<string>(doc.id);
  const [streaming, setStreaming] = useState(false);

  // 切换画布标签或打开本地画布文件时，自动加载该画布保存的 AI 聊天记录
  useEffect(() => {
    if (hydratedDocIdRef.current === doc.id) return;
    hydratedDocIdRef.current = doc.id;
    setMessages(
      (doc.aiChatHistory ?? []).map((m) => ({
        id: m.id,
        role: m.role,
        content: m.text,
        fromModel: m.role === 'assistant',
      }))
    );
  }, [doc.id, doc.aiChatHistory]);

  // 对话变化且非流式输出中时，自动持久化到当前画布文档（关闭 AI 窗口不丢失，随画布保存）
  useEffect(() => {
    if (streaming) return;
    const serialized = messages
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({
        id: m.id,
        role: m.role,
        text: m.content,
      }));
    const prev = doc.aiChatHistory ?? [];
    const same =
      prev.length === serialized.length &&
      prev.every((p, i) => p.id === serialized[i].id && p.role === serialized[i].role && p.text === serialized[i].text);
    if (!same) {
      setDocAiChatHistory(serialized);
    }
  }, [messages, streaming, doc.aiChatHistory, setDocAiChatHistory]);
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null);
  /** 是否在对话中展示内置模型的思考过程（默认开启，可持久化关闭） */
  const [showReasoning, setShowReasoning] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SHOW_REASONING_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  /**
   * 画布写入自动应用开关。
   * 关闭（默认）：模型提出的每一条写入都停在「待人工批准」，由用户逐条或一键批准。
   * 开启：提议解析完成后立即写入画布，不再逐条拦截（写入结果仍逐条回显，可继续手动重试）。
   */
  const [autoApplyTools, setAutoApplyTools] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_APPLY_TOOLS_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleAutoApplyTools = () => {
    setAutoApplyTools((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTO_APPLY_TOOLS_KEY, next ? 'true' : 'false');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  /** 化学技能包：把领域操作要点注入系统提示词，显著提升弱化学模型的表现 */
  const [chemSkills] = useState<ChemSkillDefinition[]>(() => getAllChemSkills());
  const activeSkillIds = chemSkills.map((sk) => sk.id);

  const toggleShowReasoning = () => {
    setShowReasoning((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SHOW_REASONING_KEY, next ? 'true' : 'false');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const allPresets = [...BUILTIN_PROVIDER_PRESETS, ...customPresets];
  const activePresetObj = allPresets.find((p) => p.id === selectedPresetId);
  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const currentSavedModels = savedModelsByPreset[selectedPresetId] ?? [];
  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '');
  const hasRemoteForCurrentUrl = remoteModels !== null && remoteFetchedUrl === normalizedBaseUrl;
  const remoteSet = hasRemoteForCurrentUrl ? new Set(remoteModels) : null;

  const persistAll = (next: {
    presetId: string;
    deployMode: DeployMode;
    baseUrl: string;
    model: string;
    apiKey: string;
    useLocalOnly: boolean;
    customList: ProviderPreset[];
    savedMap: Record<string, string[]>;
    endpointsMap?: Record<string, SavedEndpointSnapshot>;
  }) => {
    const nextEndpoints: Record<string, SavedEndpointSnapshot> = {
      ...(next.endpointsMap ?? savedEndpointsByPreset),
    };
    if (next.baseUrl.trim()) {
      nextEndpoints[next.presetId] = {
        baseUrl: next.baseUrl.trim(),
        model: next.model.trim(),
        deployMode: next.deployMode,
      };
    }
    setSavedEndpointsByPreset(nextEndpoints);
    try {
      localStorage.setItem('carbene_ai_preset_id', next.presetId);
      localStorage.setItem('carbene_ai_deploy_mode', next.deployMode);
      localStorage.setItem('carbene_ai_url', next.baseUrl);
      localStorage.setItem('carbene_ai_model', next.model);
      localStorage.setItem('carbene_ai_key', next.apiKey);
      localStorage.setItem('carbene_ai_local_only', next.useLocalOnly ? 'true' : 'false');
    } catch {
      // ignore
    }
    saveCustomPresetsLocal(next.customList);
    saveModelsMapLocal(next.savedMap);
    saveEndpointsMapLocal(nextEndpoints);
    setAiConfig({
      presetId: next.presetId,
      deployMode: next.deployMode,
      baseUrl: next.baseUrl,
      model: next.model,
      apiKey: next.apiKey,
      useLocalOnly: next.useLocalOnly,
      customPresets: serializeCustomPresets(next.customList),
      savedModelsByPreset: next.savedMap,
      savedEndpointsByPreset: nextEndpoints,
    });
  };

  const updateCurrentSavedModels = (nextList: string[], overrideModel?: string) => {
    const deduped = Array.from(new Set(nextList.map((s) => s.trim()).filter(Boolean)));
    const nextMap = { ...savedModelsByPreset, [selectedPresetId]: deduped };
    setSavedModelsByPreset(nextMap);
    const nextModel = overrideModel !== undefined ? overrideModel : model;
    if (overrideModel !== undefined) setModel(overrideModel);
    persistAll({
      presetId: selectedPresetId,
      deployMode,
      baseUrl: baseUrl.trim(),
      model: nextModel.trim(),
      apiKey,
      useLocalOnly,
      customList: customPresets,
      savedMap: nextMap,
    });
  };

  const applyPreset = (p: ProviderPreset) => {
    // 重复点击当前已选预设时绝不清空用户已填写的 Base URL / 模型名
    if (p.id === selectedPresetId) return;

    // 切走前先记住当前预设的自定义地址与模型，切回时自动还原
    let nextEndpoints = savedEndpointsByPreset;
    if (baseUrl.trim() || model.trim()) {
      nextEndpoints = {
        ...savedEndpointsByPreset,
        [selectedPresetId]: {
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          deployMode,
        },
      };
      setSavedEndpointsByPreset(nextEndpoints);
      saveEndpointsMapLocal(nextEndpoints);
    }

    const remembered = nextEndpoints[p.id];
    const saved = savedModelsByPreset[p.id];
    const nextMode = p.dualMode && remembered?.deployMode ? remembered.deployMode : p.deployMode;
    const nextUrl = remembered?.baseUrl?.trim() ? remembered.baseUrl : p.baseUrl;
    const nextModel = remembered?.model?.trim()
      ? remembered.model
      : p.model || (saved && saved[0]) || '';

    setSelectedPresetId(p.id);
    setDeployMode(nextMode);
    setBaseUrl(nextUrl);
    setModel(nextModel);
    setRemoteModels(null);
    setRemoteFetchedUrl('');
    setModelStatus(null);
    setModelFilter('');
    if (nextMode === 'local') {
      setUseLocalOnly(false);
    }
  };

  const handleSwitchDualMode = (mode: DeployMode) => {
    setDeployMode(mode);
    if (mode === 'local' && !baseUrl.trim()) {
      setBaseUrl('http://localhost:11434/v1');
    } else if (mode === 'api' && baseUrl.trim() === 'http://localhost:11434/v1') {
      setBaseUrl('');
    }
    if (activePresetObj?.userAdded) {
      const nextList = customPresets.map((item) =>
        item.id === activePresetObj.id
          ? {
              ...item,
              deployMode: mode,
              tag: mode === 'local' ? '自定义·本地' : '自定义·API',
            }
          : item
      );
      setCustomPresets(nextList);
      saveCustomPresetsLocal(nextList);
    }
  };

  const handleFetchRemoteList = async (): Promise<string[] | null> => {
    const targetUrl = baseUrl.trim().replace(/\/+$/, '');
    if (!targetUrl) {
      setModelStatus({ kind: 'err', text: '请先填写 Base URL 再拉取模型列表' });
      return null;
    }
    setFetchingModels(true);
    setModelStatus({ kind: 'info', text: '正在拉取 /models 在线模型列表…' });
    try {
      const list = await fetchAiModels(targetUrl, apiKey);
      setRemoteModels(list);
      setRemoteFetchedUrl(targetUrl);
      if (list.length === 0) {
        setModelStatus({ kind: 'info', text: '接口返回成功，但模型列表为空（0 个）' });
      } else {
        setModelStatus({ kind: 'ok', text: `已拉取 ${list.length} 个可用模型` });
      }
      return list;
    } catch (err) {
      setModelStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
      return null;
    } finally {
      setFetchingModels(false);
    }
  };

  const handleAddAllModels = async () => {
    const list = hasRemoteForCurrentUrl && remoteModels ? remoteModels : await handleFetchRemoteList();
    if (!list || list.length === 0) return;
    const beforeCount = currentSavedModels.length;
    const merged = Array.from(new Set([...currentSavedModels, ...list]));
    const addedCount = merged.length - beforeCount;
    const nextActiveModel = model.trim() ? model : list[0];
    updateCurrentSavedModels(merged, nextActiveModel);
    setModelStatus({
      kind: 'ok',
      text:
        addedCount > 0
          ? `已添加 ${addedCount} 个模型（当前共保存 ${merged.length} 个）`
          : `全部 ${list.length} 个模型均已在列表中`,
    });
  };

  const handlePruneInvalidModels = async () => {
    // 总是拉取最新 /models 进行权威比对，避免用过期的旧缓存误删
    const fresh = await handleFetchRemoteList();
    if (!fresh) return;
    const validSet = new Set(fresh);
    const currentTrimmed = model.trim();
    const hadCurrentInvalid = Boolean(currentTrimmed) && !validSet.has(currentTrimmed);

    const kept = currentSavedModels.filter((m) => validSet.has(m));
    const removedCount = currentSavedModels.length - kept.length;

    let nextModel = model;
    if (hadCurrentInvalid) {
      nextModel = kept[0] ?? '';
    }

    if (removedCount === 0 && !hadCurrentInvalid) {
      setModelStatus({
        kind: 'ok',
        text:
          currentSavedModels.length > 0
            ? `已校验：全部 ${currentSavedModels.length} 个已保存模型均在线有效`
            : '当前模型有效，无可清理的失效模型',
      });
      return;
    }

    updateCurrentSavedModels(kept, nextModel);
    const extra = hadCurrentInvalid
      ? `；当前失效模型「${currentTrimmed}」已${nextModel ? `切换为 ${nextModel}` : '清空'}`
      : '';
    setModelStatus({
      kind: 'ok',
      text: `已移除 ${removedCount + (hadCurrentInvalid && !currentSavedModels.includes(currentTrimmed) ? 1 : 0)} 个失效模型（剩余 ${kept.length} 个有效）${extra}`,
    });
  };

  const handleToggleSingleModel = (modelId: string) => {
    if (currentSavedModels.includes(modelId)) {
      const next = currentSavedModels.filter((m) => m !== modelId);
      updateCurrentSavedModels(next);
    } else {
      updateCurrentSavedModels([...currentSavedModels, modelId], model.trim() ? undefined : modelId);
    }
  };

  const handleAddCustomPreset = () => {
    const label = newPresetName.trim();
    const url =
      newPresetUrl.trim() || (newPresetMode === 'local' ? 'http://localhost:11434/v1' : '');
    if (!label || !url) return;
    const item = toProviderPreset({
      id: `user-${Date.now()}`,
      label,
      deployMode: newPresetMode,
      baseUrl: url,
      model: newPresetModel.trim(),
    });
    const next = [...customPresets, item];
    setCustomPresets(next);
    saveCustomPresetsLocal(next);
    applyPreset(item);
    setAddingPreset(false);
    setNewPresetName('');
    setNewPresetMode('api');
    setNewPresetUrl('');
    setNewPresetModel('');
  };

  const handleDeleteCustomPreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    const nextMap = { ...savedModelsByPreset };
    delete nextMap[id];
    setCustomPresets(next);
    setSavedModelsByPreset(nextMap);
    saveCustomPresetsLocal(next);
    saveModelsMapLocal(nextMap);
    if (selectedPresetId === id) {
      applyPreset(BUILTIN_PROVIDER_PRESETS[0]);
    }
  };

  const handleSaveConfig = () => {
    const trimmedUrl = baseUrl.trim();
    const trimmedModel = model.trim();
    const allowKeyFree = deployMode === 'local' || isLocalhostEndpoint(trimmedUrl);
    const shouldUseLocalOnly = !trimmedUrl || (!apiKey.trim() && !allowKeyFree);
    setUseLocalOnly(shouldUseLocalOnly);
    // 保存配置时若填了模型名，自动收录进当前源的已保存模型列表
    const nextSavedForPreset =
      trimmedModel && !currentSavedModels.includes(trimmedModel)
        ? [...currentSavedModels, trimmedModel]
        : currentSavedModels;
    const nextMap = { ...savedModelsByPreset, [selectedPresetId]: nextSavedForPreset };
    setSavedModelsByPreset(nextMap);
    persistAll({
      presetId: selectedPresetId,
      deployMode,
      baseUrl: trimmedUrl,
      model: trimmedModel,
      apiKey,
      useLocalOnly: shouldUseLocalOnly,
      customList: customPresets,
      savedMap: nextMap,
    });
    setShowSettings(false);
  };

  const handleApproveProposal = async (msgId: string, proposal: CanvasToolProposal) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              toolProposals: m.toolProposals?.map((p) =>
                p.id === proposal.id
                  ? { ...p, status: 'executing', resultMessage: undefined }
                  : p
              ),
            }
          : m
      )
    );
    try {
      const resultMsg = await executeCanvasToolProposal(proposal);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                toolProposals: m.toolProposals?.map((p) =>
                  p.id === proposal.id
                    ? { ...p, status: 'approved', resultMessage: resultMsg }
                    : p
                ),
              }
            : m
        )
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                toolProposals: m.toolProposals?.map((p) =>
                  p.id === proposal.id
                    ? { ...p, status: 'error', resultMessage: errMsg }
                    : p
                ),
              }
            : m
        )
      );
    }
  };

  const handleRejectProposal = (msgId: string, proposalId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              toolProposals: m.toolProposals?.map((p) =>
                p.id === proposalId
                  ? { ...p, status: 'rejected', resultMessage: '已由用户拒绝，未修改画布' }
                  : p
              ),
            }
          : m
      )
    );
  };

  const handleApproveAllProposals = async (msgId: string, proposals: CanvasToolProposal[]) => {
    for (const p of proposals) {
      if (p.status === 'pending' || p.status === 'error') {
        await handleApproveProposal(msgId, p);
      }
    }
  };

  const handleRejectAllProposals = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              toolProposals: m.toolProposals?.map((p) =>
                p.status === 'pending' || p.status === 'error'
                  ? { ...p, status: 'rejected', resultMessage: '已由用户拒绝，未修改画布' }
                  : p
              ),
            }
          : m
      )
    );
  };

  const handleUpdateProposalSmiles = (
    msgId: string,
    proposalId: string,
    nodeKey: string | null,
    nextSmiles: string
  ) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId || !m.toolProposals) return m;
        return {
          ...m,
          toolProposals: m.toolProposals.map((p) => {
            if (p.id !== proposalId) return p;
            if (p.args.tool === 'add_molecule_node' || p.args.tool === 'replace_node_structure') {
              const nextArgs = { ...p.args, smiles: nextSmiles };
              const nextDetails = [
                `${p.args.tool === 'replace_node_structure' ? '新 ' : ''}SMILES: ${nextSmiles}`,
                ...(p.args.notes ? [`备注: ${p.args.notes}`] : []),
              ];
              return { ...p, args: nextArgs, details: nextDetails, status: 'pending', resultMessage: undefined };
            }
            if (p.args.tool === 'add_reaction_route' && nodeKey) {
              const nextNodes = p.args.nodes.map((n) =>
                n.key === nodeKey ? { ...n, smiles: nextSmiles } : n
              );
              const nodeMap = new Map(nextNodes.map((n) => [n.key, n]));
              const nextDetails = [
                ...nextNodes.map((n) => {
                  const tag =
                    n.kind === 'transition_state'
                      ? '[过渡态‡] '
                      : n.kind === 'intermediate'
                        ? '[中间体] '
                        : '';
                  const spin = n.spin_label ? ` (${n.spin_label})` : '';
                  return `分子 [${n.key}] ${tag}${n.title}${spin} · ${n.smiles}`;
                }),
                ...p.args.steps.map((s) => {
                  const fromNames = s.from_keys.map((k) => nodeMap.get(k)?.title ?? k).join(' + ');
                  const toNames = s.to_keys.map((k) => nodeMap.get(k)?.title ?? k).join(' + ');
                  const yText = s.yield_percent !== undefined ? ` (${s.yield_percent}%)` : '';
                  const arrowGlyph =
                    s.arrow_kind === 'equilibrium'
                      ? '⇌'
                      : s.arrow_kind === 'resonance'
                        ? '↔'
                        : s.arrow_kind === 'retrosynthesis'
                          ? '⇒'
                          : '→';
                  return `反应：${fromNames} —[${s.reagents}${yText}]${arrowGlyph} ${toNames}`;
                }),
              ];
              return {
                ...p,
                args: { ...p.args, nodes: nextNodes },
                details: nextDetails,
                status: 'pending',
                resultMessage: undefined,
              };
            }
            return p;
          }),
        };
      })
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = prompt.trim();
    if (!q || streaming) return;

    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', content: q };
    const assistantId = `a-${Date.now() + 1}`;

    const allowKeyFree = deployMode === 'local' || isLocalhostEndpoint(baseUrl);
    const canCallRemote =
      !useLocalOnly &&
      Boolean(baseUrl.trim()) &&
      Boolean(model.trim()) &&
      (Boolean(apiKey.trim()) || allowKeyFree);

    if (!canCallRemote) {
      const localReply = buildLocalChemAssistantReply(
        q,
        activeNode?.title ?? '空节点',
        activeNode?.graph ?? null,
        activeOclAnalysis
      );
      setMessages((prev) => [
        ...prev,
        userMsg,
        { id: assistantId, role: 'assistant', content: localReply, fromModel: false },
      ]);
      setPrompt('');
      return;
    }

    setMessages((prev) => [
      ...prev,
      userMsg,
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        reasoning: '',
        reasoningOpen: true,
        fromModel: true,
      },
    ]);
    setPrompt('');
    setStreaming(true);

    const chemFacts = buildDeterministicChemContext(
      activeNode?.title ?? '空节点',
      activeNode?.graph ?? null,
      activeOclAnalysis,
      q
    );
    const canvasNodesList =
      doc.nodes.length === 0
        ? '当前画布为空（0 个分子节点）。'
        : `当前画布已有节点：\n${doc.nodes
            .map((n) => {
              const extra = [
                n.kind && n.kind !== 'molecule' ? `类型=${n.kind}` : '',
                n.spin_label ? `自旋=${n.spin_label}` : '',
              ]
                .filter(Boolean)
                .join(' | ');
              return `  - id="${n.id}" | 标题="${n.title}" | 分子式=${computeSummary(n.graph).formula}${extra ? ` | ${extra}` : ''}`;
            })
            .join('\n')}`;

    const sysPrompt = [
      `你是 Carbene 的严谨化学副驾驶。以下是由 Carbene 本地确定性内核实时计算出的当前分子事实（节点「${activeNode?.title ?? '空'}」），请严格以这些确定性数据为依据用中文简洁回答，不要编造与数据矛盾的分子式或构型：`,
      chemFacts,
      '',
      canvasNodesList,
      '',
      '【只读查询与内核自检工具（任何权限下均完全开放、免审批，系统自动执行并回传结果）】',
      '你可以随时直接调用以下只读工具获取实时应用状态、画布数据与化学事实，系统会自动执行并把确定性结果回传给你继续作答：',
      '- get_canvas_state(): 读取当前画布所有分子节点、反应边（含 edge_id）、选中状态与反应条件。',
      '- get_app_state_and_settings(): 读取当前全部应用设置（主题、缩放、温压溶剂条件、自动检查更新）、所有工作区组件开关状态、草稿纸内容与收藏列表。',
      '- lookup_substance_encyclopedia(query): 查本地物质百科（CAS、分子式、MW、熔沸点、pKa、溶解性、GHS 危害、安全要点、用途、SMILES）。',
      '- search_reaction_mechanism_kb(query): 检索本地反应机理知识库（SMIRKS、典型试剂、ΔH‡/ΔS‡、选择性与分步弯箭头）。',
      '- run_chem_kernel_check(mode, reagents?): 调用确定性内核——同锅试剂安全红牌 / 当前分子 Eyring 反应边预测 / 精确质量与结构简式。',
      '重要：凡是涉及当前界面状态/设置/草稿纸内容、具体试剂或溶剂的物性/安全/相容性、人名反应机理、合成路线规划，或你不确定的事实，**必须先调用上述只读工具核实**，再基于返回结果作答。不要凭记忆臆断。',
      '',
      '【画布写入、组件控制与全局设置工具（受顶部权限模式控制：人工确认 / 完全权限）】',
      '1. 你拥有最高级别的工作区控制与写入工具：',
      '   - 组件开关控制：control_workspace_panel（打开/关闭/切换 3D 检视器、草稿纸、化学资料库、元素周期表、单位换算、实验报告、热力学图谱、设置面板、AI 侧边栏等任意组件）。',
      '   - 应用设置修改：update_app_settings（修改主题 themeId、画布/节点缩放、反应温度/压强/溶剂/反应时间/相态等全局条件、自动检查更新开关）。',
      '   - 草稿纸读写：update_scratchpad（替换、追加或清空草稿纸笔记）。',
      '   - 画布编辑与反应笔记：add_molecule_node、add_reaction_route、connect_reaction_edge、delete_reaction_edges、edit_reaction_note、update_node_notes、replace_node_structure、delete_molecule_node、auto_layout_canvas 等。',
      '2. 画布支持完整教材级化学方程式渲染（写入后自动分层排版）：',
      '   - 多反应物/多产物（A + B ⟶ C + D）：在 add_reaction_route.steps 中优先使用 from_keys: ["n1","n2"]、to_keys: ["n3","n4"]（或在 connect_reaction_edge 用 from_node_ids/to_node_ids），把关键参与反应物画为独立卡片并用 "+" 相连，不要把核心反应物全塞进 reagents 文本。',
      '   - 中间体与过渡态：节点设置 kind="intermediate"（自动渲染 [ ⋯ ] 方括号）或 kind="transition_state"（自动渲染 [ ⋯ ]‡），并可用 spin_label 标注电子/自旋态（如 "单线态 ↑↓"、"三线态 ↑↑"、"1,3-双自由基 ↑↑"）。',
      '   - 箭头与分步机理图谱：步骤可设置 arrow_kind（"forward"/"equilibrium"/"resonance"/"retrosynthesis"）、step_label，并在匹配时绑定 mechanism_atlas_id（如 carbene_ccl2_generation、carbene_singlet_cyclopropanation、carbene_triplet_skell、sn2_walden、e2_anti、diels_alder_4_2、suzuki_miyaura_coupling、inorg_lewis_bf3_nh3 等 25 套内置教材图谱）。',
      '3. 当用户要求操作组件、修改设置、读写草稿纸、画结构、写入路线、删除反应边或编辑反应笔记时，请直接调用对应工具，不必反复口头询问——在「人工确认」模式下会弹出审批卡片由用户把关，在「完全权限」模式下会自动执行。',
      '4. 若用户只是提问、解释机理或核对数据，则不要调用写入/控制工具，仅调用只读工具并用文字回答即可。',
      '5. 填写 SMILES 时务必核对每个环编号成对闭合（如四氢萘为 C1CCCc2ccccc21，不是 C1CCCc2ccccc2）且碳链数目准确。',
      ...chemSkills
        .filter((sk) => activeSkillIds.includes(sk.id))
        .flatMap((sk) => ['', sk.instructions]),
    ].join('\n');

    const allTools = [...READONLY_CHEM_AI_TOOLS, ...CANVAS_AI_TOOLS];
    const baseHistory: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: sysPrompt },
      ...messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: q },
    ];
    const allTraces: Array<{ badge: string }> = [];
    const carriedWriteCalls: AiToolCall[] = [];
    let totalReasoning = '';

    const runAgentRound = async (
      roundMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
      round: number
    ): Promise<void> => {
      let accText = '';
      let accReasoning = '';
      let accRawStream = '';
      let accToolCalls: AiToolCall[] = [];
      let hadError = false;

      await streamAiChat({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || 'local',
        model: model.trim(),
        tools: allTools,
        messages: roundMessages,
        requestReasoning: true,
        onReasoning: (delta) => {
          accReasoning += delta;
          totalReasoning += delta;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, reasoning: totalReasoning, reasoningOpen: true }
                : m
            )
          );
        },
        onDelta: (delta) => {
          accRawStream += delta;
          const split = splitThinkTags(accRawStream);
          const mergedReasoning = (totalReasoning + split.reasoning).trim();
          accText = split.content;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: split.content,
                    reasoning: mergedReasoning || undefined,
                    // 思考过程保持展开：用户既然打开了「思考过程」开关，就该直接看到内容，
                    // 而不是每次都要手动点开（之前这里一旦有正文就自动折叠，造成「没显示」的错觉）。
                    reasoningOpen: true,
                  }
                : m
            )
          );
        },
        onToolCalls: (calls) => {
          accToolCalls = calls;
        },
        onDone: () => {},
        onError: (err) => {
          hadError = true;
          const fallback = buildLocalChemAssistantReply(
            q,
            activeNode?.title ?? '空节点',
            activeNode?.graph ?? null,
            activeOclAnalysis
          );
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: `外部 LLM 连接失败（${err}），已自动回退到本地确定性化学分析：\n\n${fallback}`,
                    fromModel: false,
                    reasoningOpen: false,
                  }
                : m
            )
          );
        },
      });

      if (hadError) {
        setStreaming(false);
        return;
      }

      // 只读知识库工具：自动执行并回灌结果，最多 3 轮，避免无限循环；
      // 同时暂存本轮并发返回的写入/控制类工具调用，防止模型在下一轮不再重复输出导致丢失。
      const readOnlyCalls = accToolCalls.filter((c) => isReadOnlyChemTool(c.name));
      const writeCalls = accToolCalls.filter((c) => !isReadOnlyChemTool(c.name));
      for (const wc of writeCalls) {
        const sig = `${wc.name}:${wc.arguments}`;
        if (!carriedWriteCalls.some((x) => `${x.name}:${x.arguments}` === sig)) {
          carriedWriteCalls.push(wc);
        }
      }

      if (readOnlyCalls.length > 0 && round < 3) {
        const executed = await Promise.all(
          readOnlyCalls.map((c) => executeReadOnlyChemTool(c, activeNode?.graph ?? null))
        );
        for (const tr of executed) allTraces.push({ badge: tr.badge });
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, toolTraces: [...allTraces] } : m))
        );
        const toolObsText = executed
          .map((tr) => `【工具返回 · ${tr.badge}】\n${tr.resultText}`)
          .join('\n\n');
        const nextMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
          ...roundMessages,
          {
            role: 'assistant',
            content: accText || `已调用本地只读工具：${executed.map((e) => e.badge).join('；')}`,
          },
          {
            role: 'user',
            content: `以下是 Carbene 返回的真实只读查询结果，请据此继续完成用户任务（如需写入画布、控制组件或修改设置请调用对应工具）：\n\n${toolObsText}`,
          },
        ];
        await runAgentRound(nextMessages, round + 1);
        return;
      }

      const finalSplit = splitThinkTags(accRawStream);
      const finalReasoning = (totalReasoning + finalSplit.reasoning).trim();
      const proposals = parseCanvasToolProposals(carriedWriteCalls, finalSplit.content || accText);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content:
                  proposals.length > 0
                    ? stripToolFencesForDisplay(finalSplit.content || m.content) ||
                      (autoApplyTools
                        ? `已生成 ${proposals.length} 项操作，正在完全权限模式下自动执行…`
                        : `已生成 ${proposals.length} 项操作提议，请核对下方内容并点击批准执行。`)
                    : finalSplit.content || m.content,
                reasoning: finalReasoning || m.reasoning || undefined,
                toolTraces: allTraces.length > 0 ? [...allTraces] : m.toolTraces,
                ...(proposals.length > 0 ? { toolProposals: proposals } : {}),
              }
            : m
        )
      );

      if (proposals.length > 0 && autoApplyTools) {
        for (const proposal of proposals) {
          await handleApproveProposal(assistantId, proposal);
        }
      }
      setStreaming(false);
    };

    await runAgentRound(baseHistory, 1);
  };

  const allowKeyFreeNow = deployMode === 'local' || isLocalhostEndpoint(baseUrl);
  const isRemoteModelActive =
    !useLocalOnly &&
    Boolean(baseUrl.trim()) &&
    Boolean(model.trim()) &&
    (Boolean(apiKey.trim()) || allowKeyFreeNow);
  const activeModeLabel = isRemoteModelActive
    ? `${activePresetObj?.label ?? (allowKeyFreeNow ? '本地' : 'API')} · ${model.trim()}`
    : '内置离线化学诊断 (免Key)';

  const filteredRemoteModels = (remoteModels ?? []).filter((id) =>
    !modelFilter.trim() ? true : id.toLowerCase().includes(modelFilter.trim().toLowerCase())
  );

  return (
    <aside
      style={{ width: sidebarWidth }}
      className="relative max-w-[92vw] h-full bg-slate-900 flex flex-col overflow-hidden text-xs shrink-0"
    >
      {/* 左侧边缘拖拽调宽手柄 */}
      <div
        onPointerDown={(e) => {
          e.preventDefault();
          resizingSidebarRef.current = { startX: e.clientX, origW: sidebarWidth };
        }}
        className="absolute top-0 left-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-sky-500/35 z-20 transition-colors"
        title="向左/右拖动调整 AI 侧边栏宽度"
      />
      <div className="h-10 px-3 border-b border-slate-800 flex items-center justify-between shrink-0 bg-slate-950/70">
        <span className="font-semibold text-slate-100 flex items-center gap-1.5">
          <Bot className="w-3.5 h-3.5 text-[var(--cb-accent)]" />
          AI 助手
          <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-normal text-slate-400">
            · 聊天随画布保存
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] border ${
              showSettings
                ? 'cb-block-active'
                : 'text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
            title="配置模型源（Gemini / DeepSeek / Qwen 本地 / 自定义）"
          >
            <Settings className="w-3 h-3" />
            模型源
          </button>
          <button
            type="button"
            onClick={toggleCopilotDrawer}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            title="关闭 AI 助手（聊天记录将保留）"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 当前模式与权限控制条（任何权限模式下均无限制允许读取） */}
      <div className="px-3 py-1 border-b border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-1.5 text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">
        <span className="inline-flex items-center gap-1 text-emerald-300 font-mono truncate min-w-0">
          <Cpu className="w-3 h-3 shrink-0" />
          <span className="truncate">{activeModeLabel}</span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleAutoApplyTools}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[calc(0.5625rem*var(--cb-text-scale))] transition-colors"
            style={
              autoApplyTools
                ? {
                    background: 'transparent',
                    borderColor: 'rgba(239, 68, 68, 0.45)',
                    color: '#ef4444',
                  }
                : {
                    background: 'var(--cb-toggle-off-bg)',
                    borderColor: 'var(--cb-toggle-off-border)',
                    color: 'var(--cb-toggle-off-fg)',
                  }
            }
            title={
              autoApplyTools
                ? '当前为【完全权限】：AI 可直接写入画布、开关各组件窗口、修改草稿纸与应用设置（读取始终无限制放行）。点击切换为「人工确认」。'
                : '当前为【人工确认】：读取操作始终自动放行，但写入画布、开关组件或修改设置需先由你点击确认。点击切换为「完全权限」。'
            }
          >
            {autoApplyTools ? (
              <Zap className="w-2.5 h-2.5" />
            ) : (
              <ShieldCheck className="w-2.5 h-2.5" />
            )}
            {autoApplyTools ? '权限:完全权限' : '权限:人工确认'}
          </button>
          {isRemoteModelActive && (
            <button
              type="button"
              onClick={toggleShowReasoning}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[calc(0.5625rem*var(--cb-text-scale))] transition-colors"
              style={
                showReasoning
                  ? {
                      background: 'var(--cb-toggle-on-bg)',
                      borderColor: 'var(--cb-toggle-on-border)',
                      color: 'var(--cb-toggle-on-fg)',
                    }
                  : {
                      background: 'var(--cb-toggle-off-bg)',
                      borderColor: 'var(--cb-toggle-off-border)',
                      color: 'var(--cb-toggle-off-fg)',
                    }
              }
              title="是否展示内置模型的思考过程（reasoning / thinking 流）"
            >
              <BrainCircuit className="w-2.5 h-2.5" />
              思考过程{showReasoning ? '·开' : '·关'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="text-sky-400 hover:underline shrink-0"
          >
            {showSettings ? '收起配置' : '配置'}
          </button>
        </div>
      </div>

      {/* 纯 AI 对话与画布控制区（查库已统一收口至顶栏搜索框与收藏夹） */}

      {showSettings && (
        <div className="p-2.5 border-b border-slate-800 bg-slate-950 space-y-2 shrink-0 max-h-[62vh] overflow-y-auto">
          <div className="flex items-center justify-between">
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-300">模型源预设</span>
            <button
              type="button"
              onClick={() => setAddingPreset((v) => !v)}
              className="inline-flex items-center gap-0.5 text-[calc(0.625rem*var(--cb-text-scale))] text-sky-400 hover:underline"
            >
              <Plus className="w-3 h-3" />
              {addingPreset ? '取消新增' : '新增预设'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1">
            {allPresets.map((p) => {
              const active = selectedPresetId === p.id;
              return (
                <div
                  key={p.id}
                  className={`relative rounded border text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                    active
                      ? 'cb-block-active'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="w-full text-left px-2 py-1 pr-5"
                  >
                    <div className="font-semibold truncate">{p.label}</div>
                    <div
                      className={`text-[calc(0.5625rem*var(--cb-text-scale))] truncate ${
                        active ? 'text-sky-100' : 'text-emerald-400'
                      }`}
                    >
                      {p.tag}
                    </div>
                  </button>
                  {p.userAdded && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomPreset(p.id)}
                      title="删除此自定义预设"
                      className={`absolute top-1 right-1 p-0.5 rounded ${
                        active ? 'text-sky-100 hover:bg-sky-700' : 'text-slate-500 hover:text-rose-400'
                      }`}
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* 自定义预设 & 新增预设的双模式开关（API 部署 / 本地部署） */}
          {activePresetObj?.dualMode && (
            <div className="flex items-center justify-between gap-1.5 pt-0.5">
              <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">部署模式：</span>
              <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800 text-[calc(0.625rem*var(--cb-text-scale))]">
                <button
                  type="button"
                  onClick={() => handleSwitchDualMode('api')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                    deployMode === 'api'
                      ? 'cb-block-active'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Cloud className="w-3 h-3" />
                  API 部署
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchDualMode('local')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                    deployMode === 'local'
                      ? 'cb-block-active'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <HardDrive className="w-3 h-3" />
                  本地部署
                </button>
              </div>
            </div>
          )}

          {addingPreset && (
            <div className="p-2 rounded bg-slate-900 border border-sky-500/40 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-medium text-sky-300">新增自定义模型源</span>
                <div className="inline-flex rounded bg-slate-950 p-0.5 border border-slate-800 text-[calc(0.625rem*var(--cb-text-scale))]">
                  <button
                    type="button"
                    onClick={() => {
                      setNewPresetMode('api');
                      if (newPresetUrl === 'http://localhost:11434/v1') setNewPresetUrl('');
                    }}
                    className={`px-1.5 py-0.5 rounded ${
                      newPresetMode === 'api' ? 'cb-block-active' : 'text-slate-400'
                    }`}
                  >
                    API 部署
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewPresetMode('local');
                      if (!newPresetUrl.trim()) setNewPresetUrl('http://localhost:11434/v1');
                    }}
                    className={`px-1.5 py-0.5 rounded ${
                      newPresetMode === 'local' ? 'cb-block-active' : 'text-slate-400'
                    }`}
                  >
                    本地部署
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={newPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
                placeholder="预设名称（如：课题组服务器 / 本地 LM Studio）"
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
              />
              <input
                type="text"
                value={newPresetUrl}
                onChange={(e) => setNewPresetUrl(e.target.value)}
                placeholder={
                  newPresetMode === 'local'
                    ? '本地地址（默认 http://localhost:11434/v1）'
                    : 'API Base URL（OpenAI 兼容 /v1）'
                }
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
              />
              <input
                type="text"
                value={newPresetModel}
                onChange={(e) => setNewPresetModel(e.target.value)}
                placeholder="默认模型名（可选，留空自填）"
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
              />
              <button
                type="button"
                disabled={
                  !newPresetName.trim() ||
                  (newPresetMode === 'api' && !newPresetUrl.trim())
                }
                onClick={handleAddCustomPreset}
                className="w-full py-1 rounded cb-btn-primary disabled:opacity-40 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium"
              >
                保存为预设
              </button>
            </div>
          )}

          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder={
              deployMode === 'local'
                ? '本地服务地址（如 http://localhost:11434/v1）'
                : 'API Base URL（如 https://api.deepseek.com/v1）'
            }
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
          />
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              allowKeyFreeNow
                ? '本地部署可留空（免 Key）'
                : 'API Key（留空则使用内置离线化学诊断）'
            }
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
          />
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="当前使用模型 ID（可手填或点击下方拉取列表选择）"
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
          />

          {/* 模型列表管理条：拉取列表 / 添加全部模型 / 移除失效模型 */}
          <div className="grid grid-cols-3 gap-1 text-[calc(0.625rem*var(--cb-text-scale))]">
            <button
              type="button"
              disabled={fetchingModels || !baseUrl.trim()}
              onClick={() => void handleFetchRemoteList()}
              className="inline-flex items-center justify-center gap-1 py-1 px-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-sky-300 font-medium"
              title="向当前 Base URL 的 /models 接口拉取在线可用模型列表"
            >
              {fetchingModels ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RefreshCw className="w-3 h-3" />
              )}
              拉取列表
            </button>
            <button
              type="button"
              disabled={fetchingModels || !baseUrl.trim()}
              onClick={() => void handleAddAllModels()}
              className="inline-flex items-center justify-center gap-1 py-1 px-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-emerald-300 font-medium"
              title="一键将在线拉取到的全部模型添加到当前源的已保存模型列表"
            >
              <ListPlus className="w-3 h-3" />
              添加全部
            </button>
            <button
              type="button"
              disabled={fetchingModels || !baseUrl.trim()}
              onClick={() => void handlePruneInvalidModels()}
              className="inline-flex items-center justify-center gap-1 py-1 px-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-amber-300 font-medium"
              title="重新检测可用模型并清理失效项"
            >
              <Eraser className="w-3 h-3" />
              移除失效
            </button>
          </div>

          {modelStatus && (
            <div
              className={`px-2 py-1 rounded text-[calc(0.625rem*var(--cb-text-scale))] border ${
                modelStatus.kind === 'err'
                  ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                  : modelStatus.kind === 'ok'
                    ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
              }`}
            >
              {modelStatus.text}
            </div>
          )}

          {/* 当前源已保存的模型列表（一键切换 / 失效标红 / 单项移除） */}
          {currentSavedModels.length > 0 && (
            <div className="p-2 rounded bg-slate-900/90 border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                <span>已保存模型 ({currentSavedModels.length})</span>
                <button
                  type="button"
                  onClick={() => updateCurrentSavedModels([])}
                  className="text-slate-500 hover:text-rose-400"
                >
                  清空
                </button>
              </div>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                {currentSavedModels.map((mId) => {
                  const isCurrent = model.trim() === mId;
                  const isInvalid = remoteSet !== null && !remoteSet.has(mId);
                  return (
                    <span
                      key={mId}
                      className={`inline-flex items-center gap-1 pl-1.5 pr-1 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] font-mono ${
                        isInvalid
                          ? 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                          : isCurrent
                            ? 'cb-block-active'
                            : 'bg-slate-950 border-slate-700 text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setModel(mId)}
                        className="truncate max-w-[175px]"
                        title={`点击切换为 ${mId}`}
                      >
                        {mId}
                      </button>
                      {isInvalid && (
                        <span className="px-1 rounded bg-rose-500/30 text-[calc(0.5625rem*var(--cb-text-scale))] font-sans">
                          失效
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          updateCurrentSavedModels(currentSavedModels.filter((x) => x !== mId))
                        }
                        title="移除此模型"
                        className="opacity-70 hover:opacity-100"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* 在线拉取的模型候选列表（搜索过滤 + 单项添加/切换） */}
          {hasRemoteForCurrentUrl && remoteModels && remoteModels.length > 0 && (
            <div className="p-2 rounded bg-slate-900/90 border border-sky-500/30 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[calc(0.625rem*var(--cb-text-scale))]">
                <span className="text-sky-300 font-medium">
                  在线可用模型 ({filteredRemoteModels.length}/{remoteModels.length})
                </span>
                <button
                  type="button"
                  onClick={() => setRemoteModels(null)}
                  className="text-slate-400 hover:text-slate-200"
                >
                  收起
                </button>
              </div>
              {remoteModels.length > 6 && (
                <input
                  type="text"
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  placeholder="筛选模型名…"
                  className="cb-search-input w-full px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-100"
                />
              )}
              <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                {filteredRemoteModels.map((mId) => {
                  const isAdded = currentSavedModels.includes(mId);
                  const isCurrent = model.trim() === mId;
                  return (
                    <div
                      key={mId}
                      className="flex items-center justify-between gap-1 px-1.5 py-1 rounded bg-slate-950 border border-slate-800 hover:border-sky-500/40 text-[calc(0.625rem*var(--cb-text-scale))] font-mono"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModel(mId);
                          if (!isAdded) {
                            updateCurrentSavedModels([...currentSavedModels, mId], mId);
                          }
                        }}
                        className={`flex-1 text-left truncate ${
                          isCurrent ? 'text-sky-300 font-semibold' : 'text-slate-200'
                        }`}
                        title={`选用 ${mId}`}
                      >
                        {mId}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSingleModel(mId)}
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-sans text-[calc(0.5625rem*var(--cb-text-scale))] shrink-0 ${
                          isAdded
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <Check className="w-2.5 h-2.5" /> 已加
                          </>
                        ) : (
                          '+ 添加'
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setApiKey('');
                setUseLocalOnly(true);
                persistAll({
                  presetId: selectedPresetId,
                  deployMode,
                  baseUrl: baseUrl.trim(),
                  model: model.trim(),
                  apiKey: '',
                  useLocalOnly: true,
                  customList: customPresets,
                  savedMap: savedModelsByPreset,
                });
                setShowSettings(false);
              }}
              className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
            >
              仅用内置离线诊断
            </button>
            <button
              type="button"
              onClick={handleSaveConfig}
              className="flex-1 py-1 rounded cb-btn-primary font-medium"
            >
              保存并启用
            </button>
          </div>
        </div>
      )}

      {/* 对话区 */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 && (
          <div className="text-slate-400 text-center py-8 leading-relaxed">
            未配置模型时可使用<strong>本地离线分析</strong>；点击右上角「配置」可接入在线 API 或本地模型。
          </div>
        )}
        {messages.map((m) => {
          const smilesCards = m.role === 'assistant' ? extractSmilesBlocks(m.content) : [];
          const proposals = m.toolProposals ?? [];
          const pendingProposals = proposals.filter(
            (p) => p.status === 'pending' || p.status === 'error'
          );
          return (
            <div
              key={m.id}
              className={`rounded-lg p-2.5 ${
                m.role === 'user'
                  ? 'bg-sky-500/15 border border-sky-500/30 text-slate-100 ml-6'
                  : 'bg-slate-950 border border-slate-800 text-slate-200'
              }`}
            >
              {/* 内置模型（已接入的大语言模型，API 或本地来源）的思考过程 */}
              {m.role === 'assistant' && m.fromModel && showReasoning && m.reasoning && (
                <div
                  className="mb-2 rounded border overflow-hidden"
                  style={{
                    borderColor: 'var(--cb-toggle-on-border)',
                    background: 'var(--cb-toggle-on-bg)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setMessages((prev) =>
                        prev.map((x) =>
                          x.id === m.id ? { ...x, reasoningOpen: !x.reasoningOpen } : x
                        )
                      )
                    }
                    className="w-full flex items-center gap-1 px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))] hover:opacity-80"
                    style={{ color: 'var(--cb-toggle-on-fg)' }}
                    title="显示 / 收起该模型的思考过程"
                  >
                    {m.reasoningOpen ? (
                      <ChevronDown className="w-3 h-3 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3 h-3 shrink-0" />
                    )}
                    <BrainCircuit className="w-3 h-3 shrink-0" />
                    <span className="font-medium">思考过程</span>
                    <span className="opacity-60">
                      {streaming && m.reasoningOpen && !m.content ? '推理中…' : `${m.reasoning.length} 字`}
                    </span>
                  </button>
                  {m.reasoningOpen && (
                    <div
                      className="px-2 py-1.5 border-t text-[calc(0.6875rem*var(--cb-text-scale))] leading-relaxed whitespace-pre-wrap font-mono max-h-56 overflow-y-auto"
                      style={{
                        borderColor: 'var(--cb-toggle-on-border)',
                        color: 'var(--cb-ink-muted)',
                      }}
                    >
                      {m.reasoning}
                    </div>
                  )}
                </div>
              )}

              <div className="whitespace-pre-wrap leading-relaxed">
                {m.content || (m.reasoning ? '（正在思考…）' : '思考中…')}
              </div>

              {/* 已自动执行的只读知识库工具轨迹（免审批） */}
              {m.toolTraces && m.toolTraces.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {m.toolTraces.map((tr, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[calc(0.625rem*var(--cb-text-scale))]"
                      style={{
                        background: 'var(--cb-toggle-on-bg)',
                        borderColor: 'var(--cb-toggle-on-border)',
                        color: 'var(--cb-toggle-on-fg)',
                      }}
                    >
                      <Wrench className="w-2.5 h-2.5" />
                      {tr.badge}
                    </span>
                  ))}
                </div>
              )}

              {/* 模型发起的画布写入工具提议（严格人工审批门控） */}
              {proposals.length > 0 && (
                <div className="mt-2.5 space-y-2">
                  {pendingProposals.length >= 2 && (
                    <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-[calc(0.625rem*var(--cb-text-scale))]">
                      <span className="text-amber-200 font-medium">
                        共 {pendingProposals.length} 项待批准画布写入
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleApproveAllProposals(m.id, proposals)}
                          className="px-2 py-0.5 rounded cb-btn-primary font-medium"
                        >
                          全部批准
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRejectAllProposals(m.id)}
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                        >
                          全部拒绝
                        </button>
                      </div>
                    </div>
                  )}

                  {proposals.map((p) => (
                    <div
                      key={p.id}
                      className={`p-2 rounded-lg border space-y-1.5 ${
                        p.status === 'approved'
                          ? 'bg-emerald-950/35 border-emerald-500/40'
                          : p.status === 'rejected'
                            ? 'bg-slate-900/70 border-slate-800 opacity-75'
                            : p.status === 'error'
                              ? 'bg-rose-950/40 border-rose-500/50'
                              : 'bg-amber-500/10 border-amber-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-amber-300">
                          <Wrench className="w-3 h-3 shrink-0" />
                          {p.label}
                        </span>
                        <span
                          className={`text-[calc(0.5625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded font-medium ${
                            p.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : p.status === 'rejected'
                                ? 'bg-slate-800 text-slate-400'
                                : p.status === 'executing'
                                  ? 'bg-sky-500/20 text-sky-300'
                                  : p.status === 'error'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {p.status === 'approved'
                            ? '已批准并写入'
                            : p.status === 'rejected'
                              ? '已拒绝'
                              : p.status === 'executing'
                                ? '写入中…'
                                : p.status === 'error'
                                  ? '写入失败'
                                  : '待人工批准'}
                        </span>
                      </div>

                      <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-medium text-slate-100">{p.summary}</div>

                      {p.details.length > 0 && editingProposalId !== p.id && (
                        <div className="space-y-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-300 bg-slate-950/70 rounded p-1.5 border border-slate-800/80">
                          {p.details.map((line, i) => (
                            <div key={i} className="break-all">
                              {line}
                            </div>
                          ))}
                        </div>
                      )}

                      {editingProposalId === p.id &&
                        (p.args.tool === 'add_molecule_node' ||
                          p.args.tool === 'replace_node_structure' ||
                          p.args.tool === 'add_reaction_route') && (
                          <div className="space-y-1.5 bg-slate-950/70 rounded p-2 border border-slate-800/80">
                            {p.args.tool === 'add_reaction_route' ? (
                              p.args.nodes.map((node) => (
                                <div key={node.key} className="space-y-0.5">
                                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 font-medium">
                                    [{node.key}] {node.title}
                                  </div>
                                  <input
                                    type="text"
                                    value={node.smiles}
                                    onChange={(e) =>
                                      handleUpdateProposalSmiles(m.id, p.id, node.key, e.target.value)
                                    }
                                    className="w-full px-1.5 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-100"
                                  />
                                </div>
                              ))
                            ) : (
                              <input
                                type="text"
                                value={p.args.smiles}
                                onChange={(e) =>
                                  handleUpdateProposalSmiles(m.id, p.id, null, e.target.value)
                                }
                                className="w-full px-1.5 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-100"
                              />
                            )}
                          </div>
                        )}

                      {p.resultMessage && (
                        <div
                          className={`text-[calc(0.625rem*var(--cb-text-scale))] ${
                            p.status === 'approved'
                              ? 'text-emerald-300'
                              : p.status === 'error'
                                ? 'text-rose-300'
                                : 'text-slate-400'
                          }`}
                        >
                          {p.resultMessage}
                        </div>
                      )}

                      {(p.status === 'pending' || p.status === 'error') && (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProposalId(null);
                              void handleApproveProposal(m.id, p);
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded cb-btn-primary text-[calc(0.6875rem*var(--cb-text-scale))] font-medium"
                          >
                            <Check className="w-3 h-3" />
                            {p.status === 'error' ? '重试写入画布' : '批准并写入画布'}
                          </button>
                          {(p.args.tool === 'add_molecule_node' ||
                            p.args.tool === 'replace_node_structure' ||
                            p.args.tool === 'add_reaction_route') && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingProposalId(editingProposalId === p.id ? null : p.id)
                              }
                              className="inline-flex items-center justify-center py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[calc(0.625rem*var(--cb-text-scale))]"
                            >
                              {editingProposalId === p.id ? '完成' : '改SMILES'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProposalId(null);
                              handleRejectProposal(m.id, p.id);
                            }}
                            className="inline-flex items-center justify-center gap-1 py-1 px-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[calc(0.6875rem*var(--cb-text-scale))]"
                          >
                            <X className="w-3 h-3" />
                            拒绝
                          </button>
                        </div>
                      )}
                      {p.status === 'executing' && (
                        <div className="inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] text-sky-300">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          正在调用化学内核解析结构并写入画布…
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {smilesCards.map((sm, idx) => (
                <div
                  key={idx}
                  className="mt-2 p-2 rounded bg-amber-500/10 border border-amber-500/40 space-y-1.5"
                >
                  <div className="flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] text-amber-300 font-medium">
                    <AlertTriangle className="w-3 h-3" />
                    AI 推演结构，请核验
                  </div>
                  <div className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 break-all">{sm}</div>
                  <button
                    type="button"
                    onClick={() => void importByNameOrSmiles(sm)}
                    className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    载入到画布核验
                  </button>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <form
        onSubmit={(e) => void handleSend(e)}
        className="p-2.5 border-t border-slate-800 flex gap-1.5 shrink-0 bg-slate-950/70"
      >
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="输入化学问题…"
          className="flex-1 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
        />
        <button
          type="submit"
          disabled={streaming || !prompt.trim()}
          className="cb-btn-primary px-2.5 py-1.5 rounded disabled:opacity-40"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </aside>
  );
};
