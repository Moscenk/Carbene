import React, { useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Database,
  PanelRightClose,
  Send,
  Settings,
  Sparkles,
} from 'lucide-react';
import { generateOfflineIupacName } from '../kernel/iupacEngine';
import { streamAiChat } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
import { solveHuckelMO } from '../kernel/quantumEngine';
import { analyzeReactionEdge } from '../kernel/reactionKnowledgeBase';
import { predictSpectroscopy } from '../kernel/spectroscopyEngine';
import type { ChemGraph } from '../kernel/types';
import type { OclChemAnalysisResult } from '../services/oclWorkerClient';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

interface ProviderPreset {
  id: string;
  label: string;
  tag: string;
  baseUrl: string;
  model: string;
  keyFree?: boolean;
  hint: string;
}

const AI_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'ollama',
    label: 'Ollama 本机',
    tag: '免费离线·免Key',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    keyFree: true,
    hint: '本机安装 Ollama 并运行 ollama pull qwen2.5:7b 即可永久免费彻底离线使用',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio 本机',
    tag: '免费离线·免Key',
    baseUrl: 'http://localhost:1234/v1',
    model: 'local-model',
    keyFree: true,
    hint: '启动 LM Studio Local Server（默认 1234 端口）即可免 Key 离线对话',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    tag: '免费开源模型',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    hint: '国内直连，注册即可免费调用 Qwen2.5-7B-Instruct 等开源模型',
  },
  {
    id: 'zhipu',
    label: '智谱 BigModel',
    tag: 'GLM-4-Flash 免费',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    hint: '国内直连，glm-4-flash 提供免费个人调用额度',
  },
  {
    id: 'gemini',
    label: 'Google Gemini Flash',
    tag: '免费层',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.0-flash',
    hint: '在 Google AI Studio 获取免费 API Key（兼容 OpenAI 接口格式）',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter :free',
    tag: '多模型免费层',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    hint: 'OpenRouter 带 :free 后缀的开源大模型提供免费额度',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    tag: '极低成本',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    hint: 'DeepSeek 官方 API，化学推理性价比高',
  },
];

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

/**
 * 零 API Key 本地确定性化学助手兜底引擎：
 * 当用户未配置云端 Key 且未启动本机 Ollama 时，直接融合当前分子的
 * 分子式/MW、OpenChemLib CIP 与 cLogP/TPSA、Hückel HOMO/LUMO 反应位点、IR/NMR 特征峰与 24 条反应知识库，
 * 给出零幻觉的结构化化学分析报告。
 */
function buildLocalChemAssistantReply(
  question: string,
  title: string,
  graph: ChemGraph | null,
  ocl: OclChemAnalysisResult | null
): string {
  if (!graph || graph.atoms.length === 0) {
    return [
      '【本地离线化学诊断（零 API Key 模式）】',
      '当前未选中含原子的分子节点。请先在画布中双击绘制结构，或在上方查库栏输入名称/SMILES（如 咖啡因、2-溴丙烷、pep:RGD、dna:ATGC）。',
      '',
      '提示：点击右上角 ⚙ 可一键切换本机免费 Ollama 或 SiliconFlow / 智谱 / Gemini 等免费层大模型。',
    ].join('\n');
  }

  const summary = computeSummary(graph);
  const iupac = generateOfflineIupacName(graph, ocl?.cipAtoms);
  const huckel = solveHuckelMO(graph);
  const spec = predictSpectroscopy(graph, {
    solvent: 'CDCl3',
    diastereotopicIds: ocl?.diastereotopicIds,
    hoseCodes: ocl?.hoseCodes,
  });
  const rxn = analyzeReactionEdge(graph, question, {
    tempK: 298,
    solvent: 'polar_aprotic',
    energyMode: /光|hv|hν|uv/i.test(question) ? 'photochemical' : 'thermal',
  });

  const lines: string[] = [];
  lines.push(`【本地离线化学助手 · ${title}】`);
  lines.push(
    `• 基础信息：分子式 ${summary.formula} · MW ${summary.mol_weight.toFixed(2)} · 净电荷 ${summary.net_charge} · HBD/HBA = ${summary.hbd_count}/${summary.hba_count}`
  );
  if (iupac) lines.push(`• 离线命名参考：${iupac}`);
  if (ocl) {
    const cipText = [
      ...ocl.cipAtoms.map((c) => `#${c.atomId}(${c.label})`),
      ...ocl.cipBonds.map((c) => `双键#${c.bondId}(${c.label})`),
    ];
    lines.push(
      `• 成药/物性：cLogP = ${ocl.cLogP.toFixed(2)} · cLogS = ${ocl.cLogS.toFixed(2)} · TPSA = ${ocl.tpsa.toFixed(1)} Å² · 可旋转键 ${ocl.rotatableBonds}`
    );
    if (cipText.length > 0) {
      lines.push(`• CIP 立体化学：${cipText.join('、')}`);
    }
  }

  if (huckel.hasPiSystem) {
    const topElec = [...huckel.atomMetrics].sort(
      (a, b) => b.fukuiElectrophilicAttack - a.fukuiElectrophilicAttack
    )[0];
    const topNuc = [...huckel.atomMetrics].sort(
      (a, b) => b.fukuiNucleophilicAttack - a.fukuiNucleophilicAttack
    )[0];
    lines.push(
      `• Hückel 前线轨道：${huckel.aromaticityNote}；HOMO–LUMO 能隙 ${huckel.homoLumoGapBeta?.toFixed(2) ?? '—'} |β|`
    );
    if (topElec && topNuc) {
      lines.push(
        `• 反应位点预测：亲电进攻倾向 ${topElec.symbol}#${topElec.atomId} (f⁻=${(topElec.fukuiElectrophilicAttack * 100).toFixed(0)}%)；亲核进攻倾向 ${topNuc.symbol}#${topNuc.atomId} (f⁺=${(topNuc.fukuiNucleophilicAttack * 100).toFixed(0)}%)`
      );
    }
  }

  const topIr = spec.ir.peaks.slice(0, 3).map((p) => `${p.wavenumber} cm⁻¹ (${p.assignment})`);
  const topH = spec.hnmr
    .filter((h) => !h.isSolvent)
    .slice(0, 3)
    .map((h) => `δ ${h.shiftPpm.toFixed(2)} (${h.multiplicity}, ${h.protons}H)`);
  if (topIr.length > 0) lines.push(`• 关键 IR 吸收：${topIr.join('；')}`);
  if (topH.length > 0) lines.push(`• 主要 ¹H NMR：${topH.join('；')}`);

  if (rxn.matches.length > 0) {
    lines.push('• 知识库匹配反应路径：');
    for (const m of rxn.matches.slice(0, 3)) {
      lines.push(
        `  - ${m.entry.nameZh}（分支比约 ${m.branchingPercent.toFixed(0)}%，${m.entry.sourceRef}）：${m.entry.selectivity}`
      );
    }
  } else if (rxn.substrateFeatures.length > 0) {
    lines.push(`• 检出活性官能团：${rxn.substrateFeatures.join('、')}`);
  }

  lines.push('');
  lines.push(
    '（当前处于零 API Key 本地确定性模式。如需自由多轮大模型问答，请点右上角 ⚙ 选用本机免费 Ollama，或填入硅基流动 / 智谱 glm-4-flash / Gemini Flash 免费个人 Key。）'
  );
  return lines.join('\n');
}

export const CopilotDrawer: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const activeOclAnalysis = useWorkspaceStore((s) => s.activeOclAnalysis);
  const toggleCopilotDrawer = useWorkspaceStore((s) => s.toggleCopilotDrawer);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);

  const [lookupInput, setLookupInput] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [baseUrl, setBaseUrl] = useState(
    () => localStorage.getItem('cs_v3_ai_url') || 'http://localhost:11434/v1'
  );
  const [model, setModel] = useState(
    () => localStorage.getItem('cs_v3_ai_model') || 'qwen2.5:7b'
  );
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('cs_v3_ai_key') || '');
  const [useLocalOnly, setUseLocalOnly] = useState(
    () => localStorage.getItem('cs_v3_ai_local_only') !== 'false' && !localStorage.getItem('cs_v3_ai_key')
  );

  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [streaming, setStreaming] = useState(false);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
  const summary = activeNode ? computeSummary(activeNode.graph) : null;

  const applyPreset = (p: ProviderPreset) => {
    setBaseUrl(p.baseUrl);
    setModel(p.model);
    if (p.keyFree) {
      setUseLocalOnly(false);
    }
  };

  const handleSaveConfig = () => {
    localStorage.setItem('cs_v3_ai_url', baseUrl);
    localStorage.setItem('cs_v3_ai_model', model);
    localStorage.setItem('cs_v3_ai_key', apiKey);
    const shouldUseLocalOnly = !apiKey.trim() && !isLocalhostEndpoint(baseUrl);
    setUseLocalOnly(shouldUseLocalOnly);
    localStorage.setItem('cs_v3_ai_local_only', shouldUseLocalOnly ? 'true' : 'false');
    setShowSettings(false);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = prompt.trim();
    if (!q || streaming) return;

    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', content: q };
    const assistantId = `a-${Date.now() + 1}`;

    // 未配置云端 Key 且处于离线模式（或未显式开启本机 Ollama）时，直接运行零幻觉本地确定性化学助手
    const canCallRemote = Boolean(apiKey.trim()) || (!useLocalOnly && isLocalhostEndpoint(baseUrl));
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

    const sysPrompt = `你是 Carbene 的严谨化学副驾驶。当前用户选中节点「${activeNode?.title ?? '空'}」，分子式 ${summary?.formula ?? '空'}，分子量 ${summary?.mol_weight ?? 0}，净电荷 ${summary?.net_charge ?? 0}，SMILES ${activeOclAnalysis?.canonicalSmiles ?? '未知'}。请用中文简洁分析反应机理、电子效应或稳定性；若建议新分子结构，请放在 \`\`\`smiles 代码块中。`;

    await streamAiChat({
      baseUrl,
      apiKey: apiKey.trim() || 'ollama',
      model,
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

  const activeModeLabel = apiKey.trim()
    ? `云端 LLM · ${model}`
    : !useLocalOnly && isLocalhostEndpoint(baseUrl)
      ? `本机免费 LLM · ${model}`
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
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                : 'text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
            title="一键切换免费本地 Ollama / 免费云端 API 预设"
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
          {showSettings ? '收起配置' : '切换免费源'}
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
            placeholder="咖啡因、2-溴丙烷、pep:AGFV、dna:ATGC"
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
        <div className="p-2.5 border-b border-slate-800 bg-slate-950 space-y-2 shrink-0 max-h-72 overflow-y-auto">
          <div className="text-[10px] font-semibold text-slate-300">
            一键选择免费/本机开源模型源（绝不硬编码任何私有 Key）：
          </div>
          <div className="grid grid-cols-2 gap-1">
            {AI_PROVIDER_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                title={p.hint}
                className={`text-left px-2 py-1 rounded border text-[10px] transition-colors ${
                  baseUrl === p.baseUrl
                    ? 'bg-sky-600 border-sky-500 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="font-semibold truncate">{p.label}</div>
                <div
                  className={`text-[9px] truncate ${
                    baseUrl === p.baseUrl ? 'text-sky-100' : 'text-emerald-400'
                  }`}
                >
                  {p.tag}
                </div>
              </button>
            ))}
          </div>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="Base URL (如 http://localhost:11434/v1)"
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-100"
          />
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="模型名 (如 qwen2.5:7b / glm-4-flash)"
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-100"
          />
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              isLocalhostEndpoint(baseUrl)
                ? '本机 Ollama / LM Studio 可留空'
                : '个人免费 API Key（留空则使用内置离线化学诊断）'
            }
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-100"
          />
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                setApiKey('');
                setUseLocalOnly(true);
                localStorage.removeItem('cs_v3_ai_key');
                localStorage.setItem('cs_v3_ai_local_only', 'true');
                setShowSettings(false);
              }}
              className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
            >
              仅用内置离线诊断
            </button>
            <button
              type="button"
              onClick={handleSaveConfig}
              className="flex-1 py-1 rounded bg-sky-500 hover:bg-sky-400 text-white font-medium"
            >
              保存并启用
            </button>
          </div>
        </div>
      )}

      {/* 对话区 */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 && (
          <div className="text-slate-400 text-center py-6 space-y-2 leading-relaxed">
            <div>
              无需 API Key 即可直接提问——默认启用<strong>内置离线化学诊断</strong>（基于 CIP、HMO、IR/NMR 与 24 条反应知识库零幻觉回答）。
            </div>
            <div className="flex flex-wrap justify-center gap-1 pt-1">
              {['分析当前分子的反应位点与波谱', '该分子用 NaOH/EtOH 加热会发生什么？'].map(
                (q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setPrompt(q)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-sky-300"
                  >
                    {q}
                  </button>
                )
              )}
            </div>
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
          placeholder="直接提问（免Key离线诊断 或 自由LLM对话）…"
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
