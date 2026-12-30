import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { isTauriRuntime } from './shared';

export async function fetchAiModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  if (!cleanUrl) throw new Error('请先填写 Base URL');
  if (isTauriRuntime()) {
    return invoke<string[]>('ai_fetch_models', {
      baseUrl: cleanUrl,
      apiKey: apiKey.trim(),
    });
  }
  const headers: Record<string, string> = {};
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  const resp = await fetch(`${cleanUrl}/models`, { headers });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
  }
  const json = (await resp.json()) as {
    data?: Array<{ id?: string }>;
    models?: Array<{ name?: string; id?: string }>;
  };
  const raw: string[] = [];
  if (Array.isArray(json.data)) {
    for (const item of json.data) {
      if (item?.id?.trim()) raw.push(item.id.trim());
    }
  } else if (Array.isArray(json.models)) {
    for (const item of json.models) {
      const id = item?.name?.trim() || item?.id?.trim();
      if (id) raw.push(id);
    }
  }
  return Array.from(new Set(raw)).sort();
}

export interface AiToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AiToolCall {
  id: string;
  name: string;
  arguments: string;
}

interface RawToolCallDelta {
  index?: number;
  id?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

function accumulateToolCallDeltas(
  map: Map<number, AiToolCall>,
  deltas: RawToolCallDelta[] | undefined
) {
  if (!Array.isArray(deltas)) return;
  for (const tc of deltas) {
    const idx = typeof tc.index === 'number' ? tc.index : map.size;
    const prev = map.get(idx) ?? {
      id: tc.id || `call_${idx}_${Date.now()}`,
      name: '',
      arguments: '',
    };
    if (tc.id) prev.id = tc.id;
    if (tc.function?.name) prev.name += tc.function.name;
    if (tc.function?.arguments) prev.arguments += tc.function.arguments;
    map.set(idx, prev);
  }
}

function finalizeToolCalls(map: Map<number, AiToolCall>): AiToolCall[] {
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v)
    .filter((v) => v.name.trim().length > 0);
}

/**
 * 请求端「思考模式」开关。
 * vLLM / SGLang 用 chat_template_kwargs.enable_thinking，
 * 阿里云 DashScope 兼容模式用顶层 enable_thinking，
 * 其余 OpenAI 兼容端会忽略未知字段；若服务端严格校验而返回 400/422，会自动降级重试。
 */
const REASONING_REQUEST_EXTRA: Record<string, unknown> = {
  chat_template_kwargs: { enable_thinking: true },
  enable_thinking: true,
};

export async function streamAiChat(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: Array<{ role: string; content: string }>;
  tools?: AiToolDefinition[];
  onDelta: (delta: string) => void;
  /**
   * 思维链增量回调（可选）。
   * 兼容多种 OpenAI 兼容端的字段命名：reasoning_content / reasoning / thinking / thinking_content。
   * 未提供该回调时，推理内容会被静默丢弃，不影响正常回答。
   */
  onReasoning?: (delta: string) => void;
  /** 可选：请求端思考模式开关（如 vLLM/DashScope 的 enable_thinking），失败会自动降级重试 */
  requestReasoning?: boolean;
  onToolCalls?: (calls: AiToolCall[]) => void;
  onDone: () => void;
  onError: (err: string) => void;
}): Promise<void> {
  const requestId = `req_${Date.now()}`;
  const toolAcc = new Map<number, AiToolCall>();
  const flushTools = () => {
    if (!opts.onToolCalls) return;
    const calls = finalizeToolCalls(toolAcc);
    if (calls.length > 0) opts.onToolCalls(calls);
  };

  if (isTauriRuntime()) {
    let unlisten: UnlistenFn | null = null;
    try {
      unlisten = await listen<{
        requestId: string;
        delta?: string;
        reasoningDelta?: string;
        toolCallDelta?: RawToolCallDelta[];
        done: boolean;
        error?: string;
      }>('ai-chat-stream', (ev) => {
        if (ev.payload.requestId !== requestId) return;
        if (ev.payload.reasoningDelta) opts.onReasoning?.(ev.payload.reasoningDelta);
        if (ev.payload.delta) opts.onDelta(ev.payload.delta);
        if (ev.payload.toolCallDelta) {
          accumulateToolCallDeltas(toolAcc, ev.payload.toolCallDelta);
        }
        if (ev.payload.error) opts.onError(ev.payload.error);
        if (ev.payload.done) {
          flushTools();
          opts.onDone();
          unlisten?.();
        }
      });
      await invoke('ai_stream_chat', {
        request: {
          requestId,
          baseUrl: opts.baseUrl,
          apiKey: opts.apiKey,
          model: opts.model,
          messages: opts.messages,
          ...(opts.tools && opts.tools.length > 0 ? { tools: opts.tools } : {}),
          ...(opts.requestReasoning ? { extra: REASONING_REQUEST_EXTRA } : {}),
        },
      });
    } catch (e) {
      unlisten?.();
      opts.onError(e instanceof Error ? e.message : String(e));
    }
    return;
  }

  try {
    const endpoint = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const makePayload = (withTools: boolean, withReasoning: boolean) =>
      JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        stream: true,
        temperature: 0.3,
        ...(withReasoning ? REASONING_REQUEST_EXTRA : {}),
        ...(withTools && opts.tools && opts.tools.length > 0
          ? { tools: opts.tools, tool_choice: 'auto' }
          : {}),
      });
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.apiKey.trim()}`,
    };
    const post = (withTools: boolean, withReasoning: boolean) =>
      fetch(endpoint, { method: 'POST', headers, body: makePayload(withTools, withReasoning) });

    const wantReasoning = Boolean(opts.requestReasoning);
    let resp = await post(true, wantReasoning);
    // 逐级降级：先去掉思考模式参数，再去掉工具参数，兼容严格校验的兼容端
    if (wantReasoning && (resp.status === 400 || resp.status === 422)) {
      resp = await post(true, false);
    }
    if (opts.tools && opts.tools.length > 0 && (resp.status === 400 || resp.status === 422)) {
      resp = await post(false, false);
    }
    if (!resp.ok || !resp.body) {
      throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          flushTools();
          opts.onDone();
          return;
        }
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{
              delta?: {
                content?: string;
                reasoning_content?: string;
                reasoning?: string;
                thinking?: string;
                thinking_content?: string;
                tool_calls?: RawToolCallDelta[];
              };
            }>;
          };
          const delta = parsed.choices?.[0]?.delta;
          const reasoningDelta =
            delta?.reasoning_content ??
            delta?.reasoning ??
            delta?.thinking ??
            delta?.thinking_content;
          if (typeof reasoningDelta === 'string' && reasoningDelta.length > 0) {
            opts.onReasoning?.(reasoningDelta);
          }
          if (delta?.content) opts.onDelta(delta.content);
          if (delta?.tool_calls) accumulateToolCallDeltas(toolAcc, delta.tool_calls);
        } catch {
          // 忽略残片
        }
      }
    }
    flushTools();
    opts.onDone();
  } catch (e) {
    opts.onError(e instanceof Error ? e.message : String(e));
  }
}

// ===== 便携化、配置文件迁移与离线开源反应预测模型桥接 =====

