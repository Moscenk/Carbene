import React, { useState } from 'react';
import {
  AlertTriangle,
  Database,
  PanelRightClose,
  Send,
  Settings,
  Sparkles,
} from 'lucide-react';
import { streamAiChat } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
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

export const CopilotDrawer: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const toggleCopilotDrawer = useWorkspaceStore((s) => s.toggleCopilotDrawer);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);

  const [lookupInput, setLookupInput] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [baseUrl, setBaseUrl] = useState(
    () => localStorage.getItem('cs_v3_ai_url') || 'https://api.openai.com/v1'
  );
  const [model, setModel] = useState(
    () => localStorage.getItem('cs_v3_ai_model') || 'gpt-4o-mini'
  );
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('cs_v3_ai_key') || '');

  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [streaming, setStreaming] = useState(false);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
  const summary = activeNode ? computeSummary(activeNode.graph) : null;

  const handleSaveConfig = () => {
    localStorage.setItem('cs_v3_ai_url', baseUrl);
    localStorage.setItem('cs_v3_ai_model', model);
    localStorage.setItem('cs_v3_ai_key', apiKey);
    setShowSettings(false);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = prompt.trim();
    if (!q || streaming) return;
    if (!apiKey.trim()) {
      setShowSettings(true);
      return;
    }

    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', content: q };
    const assistantId = `a-${Date.now() + 1}`;
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', content: '' }]);
    setPrompt('');
    setStreaming(true);

    const sysPrompt = `你是 Carbene 的严谨化学副驾驶。当前用户选中节点「${activeNode?.title ?? '空'}」，分子式 ${summary?.formula ?? '空'}，分子量 ${summary?.mol_weight ?? 0}，净电荷 ${summary?.net_charge ?? 0}。请用中文简洁分析反应机理、电子效应或稳定性；若建议新分子结构，请放在 \`\`\`smiles 代码块中。`;

    await streamAiChat({
      baseUrl,
      apiKey,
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
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: `请求失败：${err}` } : m
          )
        );
        setStreaming(false);
      },
    });
  };

  return (
    <aside className="w-80 shrink-0 h-full bg-slate-900 border-l border-slate-800 flex flex-col overflow-hidden text-xs">
      <div className="h-10 px-3 border-b border-slate-800 flex items-center justify-between shrink-0">
        <span className="font-semibold text-slate-100 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-sky-400" />
          确定性查库 & AI 副驾驶
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            title="配置 LLM API"
          >
            <Settings className="w-3.5 h-3.5" />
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
          确定性名称查库（本地字典 → OPSIN → PubChem）
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={lookupInput}
            onChange={(e) => setLookupInput(e.target.value)}
            placeholder="输入如：咖啡因、阿司匹林、苯胺 或 SMILES"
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
        <div className="p-2.5 border-b border-slate-800 bg-slate-950 space-y-1.5 shrink-0">
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="Base URL (如 https://api.openai.com/v1)"
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px]"
          />
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="模型名 (如 gpt-4o-mini / deepseek-chat)"
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px]"
          />
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="API Key"
            className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[11px]"
          />
          <button
            type="button"
            onClick={handleSaveConfig}
            className="w-full py-1 rounded bg-sky-500 hover:bg-sky-400 text-white font-medium"
          >
            保存 API 配置
          </button>
        </div>
      )}

      {/* 对话区 */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 && (
          <div className="text-slate-500 text-center py-8 leading-relaxed">
            上方查库条支持零幻觉导入常见分子；下方可向 AI 副驾驶询问当前节点的反应机理、位阻或稳定性。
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
          placeholder="询问机理、稳定性或反应预测…"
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
