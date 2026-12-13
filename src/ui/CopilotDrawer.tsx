import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  Cpu,
  Database,
  HardDrive,
  PanelRightClose,
  Plus,
  Send,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { generateOfflineIupacName } from '../kernel/iupacEngine';
import { streamAiChat } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
import { solveHuckelMO } from '../kernel/quantumEngine';
import { analyzeReactionEdge } from '../kernel/reactionKnowledgeBase';
import { predictSpectroscopy } from '../kernel/spectroscopyEngine';
import type { ChemGraph } from '../kernel/types';
import type { OclChemAnalysisResult } from '../services/oclWorkerClient';
import {
  useWorkspaceStore,
  type CustomAiPresetItem,
} from '../store/useWorkspaceStore';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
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

const CUSTOM_PRESETS_KEY = 'carbene_ai_custom_presets';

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
    `• 基础信息：分子式 ${summary.formula} · MW ${summary.mol_weight.toFixed(2)} · 净电荷 ${summary.net_charge} · HBD/HBA = ${summary.hbd_count}/${summary.hba_count}`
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
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const activeOclAnalysis = useWorkspaceStore((s) => s.activeOclAnalysis);
  const persistedAiConfig = useWorkspaceStore((s) => s.aiConfig);
  const setAiConfig = useWorkspaceStore((s) => s.setAiConfig);
  const toggleCopilotDrawer = useWorkspaceStore((s) => s.toggleCopilotDrawer);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);

  const [lookupInput, setLookupInput] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [customPresets, setCustomPresets] = useState<ProviderPreset[]>(() => loadCustomPresets());
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => localStorage.getItem('carbene_ai_preset_id') || 'gemini'
  );
  const [deployMode, setDeployMode] = useState<DeployMode>(
    () => (localStorage.getItem('carbene_ai_deploy_mode') === 'local' ? 'local' : 'api')
  );
  const [baseUrl, setBaseUrl] = useState(() =>
    readStored('carbene_ai_url', 'cs_v3_ai_url') ||
    'https://generativelanguage.googleapis.com/v1beta/openai'
  );
  const [model, setModel] = useState(() =>
    readStored('carbene_ai_model', 'cs_v3_ai_model') || 'hydrogen'
  );
  const [apiKey, setApiKey] = useState(() => readStored('carbene_ai_key', 'cs_v3_ai_key'));
  const [useLocalOnly, setUseLocalOnly] = useState(() => {
    const savedFlag =
      localStorage.getItem('carbene_ai_local_only') ?? localStorage.getItem('cs_v3_ai_local_only');
    const savedKey = readStored('carbene_ai_key', 'cs_v3_ai_key');
    return savedFlag !== 'false' && !savedKey;
  });

  // 从便携 data/config.json 自动水合本机 AI 配置（如存在）
  useEffect(() => {
    if (!persistedAiConfig) return;
    setSelectedPresetId(persistedAiConfig.presetId || 'gemini');
    setDeployMode(persistedAiConfig.deployMode === 'local' ? 'local' : 'api');
    setBaseUrl(persistedAiConfig.baseUrl || '');
    setModel(persistedAiConfig.model || '');
    setApiKey(persistedAiConfig.apiKey || '');
    setUseLocalOnly(Boolean(persistedAiConfig.useLocalOnly));
    if (Array.isArray(persistedAiConfig.customPresets)) {
      setCustomPresets(persistedAiConfig.customPresets.map(toProviderPreset));
    }
  }, [persistedAiConfig]);

  // 新增自定义预设表单（支持 API 部署 / 本地部署双模式）
  const [addingPreset, setAddingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetMode, setNewPresetMode] = useState<DeployMode>('api');
  const [newPresetUrl, setNewPresetUrl] = useState('');
  const [newPresetModel, setNewPresetModel] = useState('');

  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [streaming, setStreaming] = useState(false);

  const allPresets = [...BUILTIN_PROVIDER_PRESETS, ...customPresets];
  const activePresetObj = allPresets.find((p) => p.id === selectedPresetId);
  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const persistAll = (next: {
    presetId: string;
    deployMode: DeployMode;
    baseUrl: string;
    model: string;
    apiKey: string;
    useLocalOnly: boolean;
    customList: ProviderPreset[];
  }) => {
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
    setAiConfig({
      presetId: next.presetId,
      deployMode: next.deployMode,
      baseUrl: next.baseUrl,
      model: next.model,
      apiKey: next.apiKey,
      useLocalOnly: next.useLocalOnly,
      customPresets: serializeCustomPresets(next.customList),
    });
  };

  const applyPreset = (p: ProviderPreset) => {
    setSelectedPresetId(p.id);
    setDeployMode(p.deployMode);
    setBaseUrl(p.baseUrl);
    setModel(p.model);
    if (p.deployMode === 'local') {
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
    // 同步更新用户自定义预设项本身的部署模式标签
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
    setCustomPresets(next);
    saveCustomPresetsLocal(next);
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
    persistAll({
      presetId: selectedPresetId,
      deployMode,
      baseUrl: trimmedUrl,
      model: trimmedModel,
      apiKey,
      useLocalOnly: shouldUseLocalOnly,
      customList: customPresets,
    });
    setShowSettings(false);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = prompt.trim();
    if (!q || streaming) return;

    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', content: q };
    const assistantId = `a-${Date.now() + 1}`;

    const allowKeyFree = deployMode === 'local' || isLocalhostEndpoint(baseUrl);
    const canCallRemote =
      Boolean(baseUrl.trim()) &&
      Boolean(model.trim()) &&
      (Boolean(apiKey.trim()) || (!useLocalOnly && allowKeyFree));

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
        { id: assistantId, role: 'assistant', content: localReply },
      ]);
      setPrompt('');
      return;
    }

    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', content: '' }]);
    setPrompt('');
    setStreaming(true);

    const chemFacts = buildDeterministicChemContext(
      activeNode?.title ?? '空节点',
      activeNode?.graph ?? null,
      activeOclAnalysis,
      q
    );
    const sysPrompt = `你是 Carbene 的严谨化学副驾驶。以下是由 Carbene 本地确定性内核实时计算出的当前分子事实（节点「${activeNode?.title ?? '空'}」），请严格以这些确定性数据为依据用中文简洁回答，不要编造与数据矛盾的分子式或构型；若建议新分子结构，请放在 \`\`\`smiles 代码块中：\n${chemFacts}`;

    await streamAiChat({
      baseUrl: baseUrl.trim(),
      apiKey: apiKey.trim() || 'local',
      model: model.trim(),
      messages: [
        { role: 'system', content: sysPrompt },
        ...messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: q },
      ],
      onDelta: (delta) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + delta } : m))
        );
      },
      onDone: () => setStreaming(false),
      onError: (err) => {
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
                }
              : m
          )
        );
        setStreaming(false);
      },
    });
  };

  const allowKeyFreeNow = deployMode === 'local' || isLocalhostEndpoint(baseUrl);
  const activeModeLabel =
    baseUrl.trim() && model.trim() && apiKey.trim()
      ? `${activePresetObj?.label ?? 'API'} · ${model.trim()}`
      : baseUrl.trim() && model.trim() && !useLocalOnly && allowKeyFreeNow
        ? `${activePresetObj?.label ?? '本地'} · ${model.trim()}`
        : '内置离线化学诊断 (免Key)';

  return (
    <aside className="w-80 xl:w-96 shrink-0 h-full bg-slate-900 border-l border-slate-800 flex flex-col overflow-hidden text-xs">
      <div className="h-10 px-3 border-b border-slate-800 flex items-center justify-between shrink-0">
        <span className="font-semibold text-slate-100 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-sky-400" />
          查库 & AI 副驾驶
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border ${
              showSettings
                ? 'bg-sky-600 text-white border-sky-500'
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
          >
            <PanelRightClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 当前模式指示条 */}
      <div className="px-3 py-1 border-b border-slate-800 bg-slate-950/70 flex items-center justify-between text-[10px] shrink-0">
        <span className="inline-flex items-center gap-1 text-emerald-300 font-mono truncate">
          <Cpu className="w-3 h-3 shrink-0" />
          {activeModeLabel}
        </span>
        <button
          type="button"
          onClick={() => setShowSettings((v) => !v)}
          className="text-sky-400 hover:underline shrink-0"
        >
          {showSettings ? '收起配置' : '配置'}
        </button>
      </div>

      {/* 1. 确定性名称转结构查库条（零幻觉优先） */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void importByNameOrSmiles(lookupInput);
          setLookupInput('');
        }}
        className="p-2.5 border-b border-slate-800 bg-slate-950/60 space-y-1.5 shrink-0"
      >
        <div className="text-[11px] font-medium text-emerald-300 flex items-center gap-1">
          <Database className="w-3 h-3" />
          确定性查库（本地字典/IUPAC/多肽/DNA → OPSIN → PubChem）
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={lookupInput}
            onChange={(e) => setLookupInput(e.target.value)}
            placeholder="输入分子名、SMILES 或序列"
            className="flex-1 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-medium"
          >
            导入
          </button>
        </div>
      </form>

      {showSettings && (
        <div className="p-2.5 border-b border-slate-800 bg-slate-950 space-y-2 shrink-0 max-h-96 overflow-y-auto">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-slate-300">模型源预设</span>
            <button
              type="button"
              onClick={() => setAddingPreset((v) => !v)}
              className="inline-flex items-center gap-0.5 text-[10px] text-sky-400 hover:underline"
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
                  className={`relative rounded border text-[10px] transition-colors ${
                    active
                      ? 'bg-sky-600 border-sky-500 text-white'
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
                      className={`text-[9px] truncate ${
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
              <span className="text-[10px] text-slate-400">部署模式：</span>
              <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800 text-[10px]">
                <button
                  type="button"
                  onClick={() => handleSwitchDualMode('api')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                    deployMode === 'api'
                      ? 'bg-sky-600 text-white'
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
                      ? 'bg-emerald-600 text-white'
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
                <span className="text-[10px] font-medium text-sky-300">新增自定义模型源</span>
                <div className="inline-flex rounded bg-slate-950 p-0.5 border border-slate-800 text-[10px]">
                  <button
                    type="button"
                    onClick={() => {
                      setNewPresetMode('api');
                      if (newPresetUrl === 'http://localhost:11434/v1') setNewPresetUrl('');
                    }}
                    className={`px-1.5 py-0.5 rounded ${
                      newPresetMode === 'api' ? 'bg-sky-600 text-white' : 'text-slate-400'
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
                      newPresetMode === 'local' ? 'bg-emerald-600 text-white' : 'text-slate-400'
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
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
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
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] text-slate-100"
              />
              <input
                type="text"
                value={newPresetModel}
                onChange={(e) => setNewPresetModel(e.target.value)}
                placeholder="默认模型名（可选，留空自填）"
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] text-slate-100"
              />
              <button
                type="button"
                disabled={
                  !newPresetName.trim() ||
                  (newPresetMode === 'api' && !newPresetUrl.trim())
                }
                onClick={handleAddCustomPreset}
                className="w-full py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-[11px] font-medium"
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
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-100"
          />
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="模型名（如 hydrogen / deepseek-flash / 本地模型名）"
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-100"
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
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-100"
          />
          <div className="flex gap-1.5">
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
              className="flex-1 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium"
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
            未配置 API Key 时自动启用<strong>内置离线化学诊断</strong>（基于 CIP、HMO、IR/NMR 与 24 条反应知识库零幻觉回答）；点击右上角「模型源」可接入官方 API 或本地模型。
          </div>
        )}
        {messages.map((m) => {
          const smilesCards = m.role === 'assistant' ? extractSmilesBlocks(m.content) : [];
          return (
            <div
              key={m.id}
              className={`rounded-lg p-2.5 ${
                m.role === 'user'
                  ? 'bg-sky-500/15 border border-sky-500/30 text-sky-100 ml-6'
                  : 'bg-slate-950 border border-slate-800 text-slate-200'
              }`}
            >
              <div className="whitespace-pre-wrap leading-relaxed">{m.content || '思考中…'}</div>
              {smilesCards.map((sm, idx) => (
                <div
                  key={idx}
                  className="mt-2 p-2 rounded bg-amber-500/10 border border-amber-500/40 space-y-1.5"
                >
                  <div className="flex items-center gap-1 text-[10px] text-amber-300 font-medium">
                    <AlertTriangle className="w-3 h-3" />
                    AI 推演结构，请核验
                  </div>
                  <div className="font-mono text-[10px] text-slate-300 break-all">{sm}</div>
                  <button
                    type="button"
                    onClick={() => void importByNameOrSmiles(sm)}
                    className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[11px]"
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
          className="px-2.5 py-1.5 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </aside>
  );
};
