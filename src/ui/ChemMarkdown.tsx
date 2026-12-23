import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, FlaskConical } from 'lucide-react';

interface ChemMarkdownProps {
  content: string;
  onImportSmiles?: (smiles: string) => void;
}

const SUB_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋',
};

const SUP_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻',
};

function formatChemTexLite(raw: string): string {
  let s = raw
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\\rightarrow|\\to/g, '→')
    .replace(/\\leftarrow/g, '←')
    .replace(/\\rightleftharpoons|\\leftrightharpoons/g, '⇌')
    .replace(/\\leftrightarrow/g, '↔')
    .replace(/\\xrightarrow\{([^}]*)\}/g, '—[$1]→')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\ddagger/g, '‡')
    .replace(/\\dagger/g, '†')
    .replace(/\\delta/g, 'δ')
    .replace(/\\sigma/g, 'σ')
    .replace(/\\pi/g, 'π')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\mu/g, 'μ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\nu/g, 'ν')
    .replace(/\\approx/g, '≈')
    .replace(/\\le|\\leq/g, '≤')
    .replace(/\\ge|\\geq/g, '≥')
    .replace(/\\pm/g, '±')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\circ/g, '°')
    .replace(/\\uparrow/g, '↑')
    .replace(/\\downarrow/g, '↓')
    .replace(/\\infty/g, '∞')
    .replace(/\\equiv/g, '≡');

  s = s.replace(/_\{([^}]+)\}/g, (_, g: string) =>
    g.split('').map((c) => SUB_MAP[c] ?? c).join('')
  );
  s = s.replace(/_([0-9+-])/g, (_, c: string) => SUB_MAP[c] ?? c);
  s = s.replace(/\^\{([^}]+)\}/g, (_, g: string) =>
    g.split('').map((c) => SUP_MAP[c] ?? c).join('')
  );
  s = s.replace(/\^([0-9+-])/g, (_, c: string) => SUP_MAP[c] ?? c);
  return s.replace(/[{}]/g, '').trim();
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|\$[^$\n]+\$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const k = `${keyPrefix}-${idx++}`;
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={k}
          className="px-1 py-0.5 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] font-mono text-[0.9em] text-[var(--cb-ink)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={k} className="font-semibold text-[var(--cb-ink)]">
          {renderInline(token.slice(2, -2), k)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={k} className="line-through opacity-75">
          {renderInline(token.slice(2, -2), k)}
        </del>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={k} className="italic">
          {renderInline(token.slice(1, -1), k)}
        </em>
      );
    } else if (token.startsWith('$') && token.endsWith('$')) {
      nodes.push(
        <span key={k} className="font-mono text-[0.95em] text-[var(--cb-ink)]">
          {formatChemTexLite(token.slice(1, -1))}
        </span>
      );
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

const CodeBlock: React.FC<{
  lang: string;
  code: string;
  onImportSmiles?: (smiles: string) => void;
}> = ({ lang, code, onImportSmiles }) => {
  const [copied, setCopied] = useState(false);
  const isSmiles = lang.toLowerCase() === 'smiles';
  const cleanSmiles = code.trim().split(/\s+/)[0] ?? '';

  if (isSmiles && cleanSmiles && onImportSmiles) {
    return (
      <div className="my-2 p-2 rounded-lg cb-bg-warn-soft border cb-border-warn-soft space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] cb-text-warn font-medium">
            <AlertTriangle className="w-3 h-3" />
            AI 推演结构，请核验
          </span>
          <button
            type="button"
            onClick={() => onImportSmiles(cleanSmiles)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded cb-btn-accent-soft border text-[calc(0.625rem*var(--cb-text-scale))] font-medium"
          >
            <FlaskConical className="w-3 h-3" />
            载入画布
          </button>
        </div>
        <div className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-[var(--cb-ink)] break-all">
          {cleanSmiles}
        </div>
      </div>
    );
  }

  return (
    <div className="my-2 rounded-lg border border-[color:var(--cb-border)] bg-[var(--cb-surface)] overflow-hidden">
      <div className="flex items-center justify-between px-2.5 py-1 border-b border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
        <span className="font-mono uppercase">{lang || 'text'}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(code);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          }}
          className="inline-flex items-center gap-1 hover:text-[var(--cb-ink)]"
        >
          {copied ? <Check className="w-3 h-3 cb-text-success" /> : <Copy className="w-3 h-3" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="p-2.5 overflow-x-auto text-[calc(0.6875rem*var(--cb-text-scale))] font-mono leading-relaxed text-[var(--cb-ink)] m-0">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

/**
 * 零依赖、XSS 安全的化学 Markdown 渲染组件（遵循 --cb-* 语义色板）
 */
export const ChemMarkdown: React.FC<ChemMarkdownProps> = ({ content, onImportSmiles }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 围栏代码块
    const fenceMatch = line.match(/^\s*```([\w+-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <CodeBlock
          key={`cb-${i}`}
          lang={lang}
          code={buf.join('\n')}
          onImportSmiles={onImportSmiles}
        />
      );
      continue;
    }

    // 块级公式 $$...$$
    if (line.trim().startsWith('$$')) {
      let expr = line.trim().slice(2);
      if (expr.endsWith('$$') && expr.length >= 2) {
        expr = expr.slice(0, -2);
        i++;
      } else {
        const buf: string[] = [expr];
        i++;
        while (i < lines.length && !lines[i].trim().endsWith('$$')) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) {
          buf.push(lines[i].trim().slice(0, -2));
          i++;
        }
        expr = buf.join(' ');
      }
      blocks.push(
        <div
          key={`math-${i}`}
          className="my-2 px-2.5 py-1.5 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] font-mono text-[calc(0.75rem*var(--cb-text-scale))] text-center text-[var(--cb-ink)] overflow-x-auto"
        >
          {formatChemTexLite(expr)}
        </div>
      );
      continue;
    }

    // 空行
    if (!line.trim()) {
      i++;
      continue;
    }

    // 水平分割线
    if (/^\s*([-*_]){3,}\s*$/.test(line)) {
      blocks.push(
        <hr key={`hr-${i}`} className="my-2 border-0 border-t border-[color:var(--cb-border)]" />
      );
      i++;
      continue;
    }

    // 标题
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2].trim();
      const cls =
        level === 1
          ? 'text-[calc(0.9375rem*var(--cb-text-scale))] font-bold mt-2.5 mb-1 text-[var(--cb-ink)]'
          : level === 2
            ? 'text-[calc(0.84375rem*var(--cb-text-scale))] font-bold mt-2.5 mb-1 text-[var(--cb-ink)]'
            : level === 3
              ? 'text-[calc(0.78125rem*var(--cb-text-scale))] font-semibold mt-2 mb-0.5 text-[var(--cb-ink)]'
              : 'text-[calc(0.75rem*var(--cb-text-scale))] font-semibold mt-1.5 mb-0.5 text-[var(--cb-ink-muted)]';
      blocks.push(
        <div key={`h-${i}`} className={cls}>
          {renderInline(text, `h-${i}`)}
        </div>
      );
      i++;
      continue;
    }

    // GFM 表格
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-2 overflow-x-auto rounded border border-[color:var(--cb-border)]">
          <table className="w-full text-left border-collapse text-[calc(0.6875rem*var(--cb-text-scale))]">
            <thead className="bg-[var(--cb-surface-alt)] border-b border-[color:var(--cb-border)]">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2 py-1 font-semibold text-[var(--cb-ink)]">
                    {renderInline(h, `th-${i}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--cb-border)]">
              {rows.map((r, ri) => (
                <tr key={ri} className="hover:bg-[var(--cb-surface-alt)]">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-2 py-1 text-[var(--cb-ink)]">
                      {renderInline(r[ci] ?? '', `td-${i}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // 引用块
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-1.5 pl-2.5 py-1 border-l-2 border-[color:var(--cb-accent)] bg-[var(--cb-surface-alt)] text-[var(--cb-ink-muted)] space-y-0.5"
        >
          {buf.map((b, bi) => (
            <div key={bi}>{renderInline(b, `bq-${i}-${bi}`)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    // 无序列表
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-1 pl-4 space-y-0.5 list-disc">
          {items.map((it, ii) => (
            <li key={ii} className="leading-relaxed">
              {renderInline(it, `ul-${i}-${ii}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // 有序列表
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-1 pl-4 space-y-0.5 list-decimal">
          {items.map((it, ii) => (
            <li key={ii} className="leading-relaxed">
              {renderInline(it, `ol-${i}-${ii}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // 普通段落（合并连续普通行）
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*```/.test(lines[i]) &&
      !/^\s*\$\$/.test(lines[i]) &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*([-*_]){3,}\s*$/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      pLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} className="my-1 leading-relaxed break-words">
        {pLines.map((pl, pi) => (
          <React.Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl, `p-${i}-${pi}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="space-y-0.5 text-[calc(0.75rem*var(--cb-text-scale))]">{blocks}</div>;
};
