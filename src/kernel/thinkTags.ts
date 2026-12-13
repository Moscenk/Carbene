/**
 * 思维链标签解析（与 UI 解耦，便于自动化测试）
 *
 * 背景：不少 OpenAI 兼容网关（vLLM / SGLang / DashScope / AMD GPU Cloud 上的 Qwen 系等）
 * 不返回 reasoning_content 字段，而是把思考内容直接写在 content 里，用 think 标签包裹。
 * 这里统一拆成「思考过程」与「正文」，避免思考文本混进正式回答。
 */

export interface ThinkSplitResult {
  /** 思维链文本（已 trim） */
  reasoning: string;
  /** 去掉思维链后的正文（已 trim） */
  content: string;
  /** 当前是否仍处于「开标签已出现但未闭合」的流式中状态 */
  thinking: boolean;
}

const TAG_RE = /<(think|thought|thinking|reasoning)>([\s\S]*?)<\/\1>/gi;
const OPEN_RE = /<(think|thought|thinking|reasoning)>([\s\S]*)$/i;

export function splitThinkTags(raw: string): ThinkSplitResult {
  if (!raw) return { reasoning: '', content: '', thinking: false };
  let reasoning = '';
  let rest = raw.replace(TAG_RE, (_m: string, _tag: string, inner: string) => {
    reasoning += inner;
    return '';
  });
  const open = rest.match(OPEN_RE);
  if (open && typeof open.index === 'number') {
    reasoning += open[2];
    rest = rest.slice(0, open.index);
    return { reasoning: reasoning.trim(), content: rest.trim(), thinking: true };
  }
  return { reasoning: reasoning.trim(), content: rest.trim(), thinking: false };
}
