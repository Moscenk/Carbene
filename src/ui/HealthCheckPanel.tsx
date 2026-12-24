import React, { useMemo, useState } from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2, ShieldCheck, Wrench } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { computeSummary, elementByNum, runValenceDiagnostics } from '../kernel/localKernel';
import { isEffectiveNuclearEdge } from '../kernel/nuclearChemEngine';
import { checkReagentCompatibility } from '../kernel/reagentSafety';
import type { ChemGraph } from '../kernel/types';

type Severity = 'error' | 'warn';

interface HealthIssue {
  id: string;
  severity: Severity;
  category: string;
  title: string;
  reason: string;
  nodeId?: string;
  edgeId?: string;
  atomIds?: number[];
  fixLabel?: string;
  fixAction?: 'open_editor' | 'auto_balance' | 'focus_node';
}

function elementCountMap(graph: ChemGraph): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const a of graph.atoms) {
    const sym = elementByNum(a.atomic_num)?.symbol ?? `Z${a.atomic_num}`;
    counts[sym] = (counts[sym] ?? 0) + 1;
    if (a.implicit_h > 0) counts['H'] = (counts['H'] ?? 0) + a.implicit_h;
  }
  return counts;
}

export const HealthCheckPanel: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const requestCanvasFocusNode = useWorkspaceStore((s) => s.requestCanvasFocusNode);
  const openNodeEditor = useWorkspaceStore((s) => s.openNodeEditor);
  const setHighlightedAtomIds = useWorkspaceStore((s) => s.setHighlightedAtomIds);
  const autoBalanceEdge = useWorkspaceStore((s) => s.autoBalanceEdge);
  const autoBalanceAllReactions = useWorkspaceStore((s) => s.autoBalanceAllReactions);
  const sandboxConditions = useWorkspaceStore((s) => s.sandboxConditions);

  const [filter, setFilter] = useState<'all' | Severity>('all');
  const [statusMsg, setStatusMsg] = useState('');

  const issues = useMemo<HealthIssue[]>(() => {
    const out: HealthIssue[] = [];
    const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));

    for (const node of doc.nodes) {
      const g = node.graph;

      // 1) 价态与电子异常
      const diags = g.overlays.diagnostics?.length ? g.overlays.diagnostics : runValenceDiagnostics(g);
      for (const d of diags) {
        if (d.severity === 'Info') continue;
        out.push({
          id: `val-${node.id}-${d.atom_id}-${d.message}`,
          severity: d.severity === 'Error' ? 'error' : 'warn',
          category: '价态',
          title: `${node.title} · 原子 #${d.atom_id}`,
          reason: `${d.message}；价态异常会导致 3D 构象优化、波谱预测与反应推演结果失真。`,
          nodeId: node.id,
          atomIds: [d.atom_id],
          fixLabel: '编辑修复',
          fixAction: 'open_editor',
        });
      }

      // 2) 2D 重原子重叠（仅真正遮挡难以辨认的结构）
      const heavy = g.atoms.filter((a) => a.atomic_num > 1);
      for (let i = 0; i < heavy.length; i++) {
        let foundOverlap = false;
        for (let j = i + 1; j < heavy.length; j++) {
          const dist = Math.hypot(heavy[i].pos_2d[0] - heavy[j].pos_2d[0], heavy[i].pos_2d[1] - heavy[j].pos_2d[1]);
          if (dist < 14) {
            out.push({
              id: `overlap-${node.id}-${heavy[i].id}-${heavy[j].id}`,
              severity: 'warn',
              category: '几何',
              title: `${node.title} · 2D 原子重叠`,
              reason: `原子 #${heavy[i].id} 与 #${heavy[j].id} 间距仅 ${dist.toFixed(1)} px，结构式符号会相互遮挡。打开 2D 编辑器点「规范化」即可重排。`,
              nodeId: node.id,
              atomIds: [heavy[i].id, heavy[j].id],
              fixLabel: '规范化',
              fixAction: 'open_editor',
            });
            foundOverlap = true;
            break;
          }
        }
        if (foundOverlap) break;
      }
    }

    // 3) 反应边未配平（明确说明哪一侧多出什么原子及影响；核反应及混合核反应遵循 A/Z 守恒而非化学元素守恒，跳过化学配平筛查）
    for (const edge of doc.edges) {
      if (isEffectiveNuclearEdge(edge, nodeMap)) continue;
      const lhs: Record<string, number> = {};
      const rhs: Record<string, number> = {};
      for (const r of edge.reactants) {
        const n = nodeMap.get(r.node_id);
        if (!n) continue;
        const c = elementCountMap(n.graph);
        for (const [k, v] of Object.entries(c)) lhs[k] = (lhs[k] ?? 0) + v * (r.coeff || 1);
      }
      for (const p of edge.products) {
        const n = nodeMap.get(p.node_id);
        if (!n) continue;
        const c = elementCountMap(n.graph);
        for (const [k, v] of Object.entries(c)) rhs[k] = (rhs[k] ?? 0) + v * (p.coeff || 1);
      }
      const allSyms = new Set([...Object.keys(lhs), ...Object.keys(rhs)]);
      const leftExtra: string[] = [];
      const rightExtra: string[] = [];
      for (const s of allSyms) {
        const diff = (lhs[s] ?? 0) - (rhs[s] ?? 0);
        if (diff > 1e-4) leftExtra.push(`${s}×${Math.round(diff)}`);
        else if (diff < -1e-4) rightExtra.push(`${s}×${Math.round(-diff)}`);
      }
      if (leftExtra.length > 0 || rightExtra.length > 0) {
        const parts: string[] = [];
        if (leftExtra.length > 0) parts.push(`左侧多出 ${leftExtra.join('、')}`);
        if (rightExtra.length > 0) parts.push(`右侧多出 ${rightExtra.join('、')}`);
        out.push({
          id: `bal-${edge.id}`,
          severity: 'warn',
          category: '守恒',
          title: `${edge.custom_title || edge.step_label || '反应边'} 未配平`,
          reason: `${parts.join('，')}（常见于缺少 H₂O / HCl 等副产物或计量系数未配平）；未配平会跳过热力学 ΔG 校验。`,
          edgeId: edge.id,
          fixLabel: '自动配平',
          fixAction: 'auto_balance',
        });
      }
    }

    // 4) 同锅高危试剂与溶剂冲突（仅真实混用冲突对触发）
    if (doc.nodes.length >= 2) {
      const rawNames = [
        ...doc.nodes.map((n) => `${n.title} ${computeSummary(n.graph).formula}`),
        sandboxConditions.solvent !== 'neat' ? sandboxConditions.solvent : '',
      ]
        .filter(Boolean)
        .join(' + ');
      const conflicts = checkReagentCompatibility(rawNames);
      for (const c of conflicts.slice(0, 5)) {
        out.push({
          id: `safety-${c.title}-${c.detail}`,
          severity: c.severity === 'error' ? 'error' : 'warn',
          category: '安全',
          title: c.title,
          reason: `${c.detail}${c.suggestion ? ` 建议：${c.suggestion}` : ''}`,
        });
      }
    }

    return out;
  }, [doc.nodes, doc.edges, sandboxConditions.solvent]);

  const errCount = issues.filter((i) => i.severity === 'error').length;
  const warnCount = issues.filter((i) => i.severity === 'warn').length;
  const visible = filter === 'all' ? issues : issues.filter((i) => i.severity === filter);

  const handleRunFix = async (issue: HealthIssue) => {
    if (issue.fixAction === 'open_editor' && issue.nodeId) {
      requestCanvasFocusNode(issue.nodeId);
      openNodeEditor(issue.nodeId);
    } else if (issue.fixAction === 'focus_node' && issue.nodeId) {
      requestCanvasFocusNode(issue.nodeId);
    } else if (issue.fixAction === 'auto_balance' && issue.edgeId) {
      const res = await autoBalanceEdge(issue.edgeId);
      setStatusMsg(res.message);
      window.setTimeout(() => setStatusMsg(''), 2500);
    }
  };

  return (
    <div
      style={{ backgroundColor: 'var(--cb-surface)', color: 'var(--cb-ink)' }}
      className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs select-text"
    >
      <div
        style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        className="px-2.5 py-2 border-b shrink-0 flex flex-wrap items-center justify-between gap-1.5"
      >
        <div className="cb-seg-group" role="group" aria-label="问题严重度筛选">
          {(
            [
              { id: 'all', label: `全部 ${issues.length}` },
              { id: 'error', label: `错误 ${errCount}` },
              { id: 'warn', label: `警告 ${warnCount}` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-1.5 py-0.5 text-[10px] font-mono ${
                filter === item.id ? 'cb-seg-active' : 'cb-seg-item'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {doc.edges.some((e) => e.arrow_kind !== 'nuclear') && warnCount > 0 && (
          <button
            type="button"
            onClick={async () => {
              const res = await autoBalanceAllReactions();
              setStatusMsg(`已配平 ${res.balancedCount} 条反应${res.failedCount > 0 ? `，${res.failedCount} 条待手调` : ''}`);
              window.setTimeout(() => setStatusMsg(''), 2800);
            }}
            className="cb-btn-crisp inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px]"
          >
            <Wrench className="w-3 h-3" />
            一键配平
          </button>
        )}
      </div>

      {statusMsg && (
        <div className="px-2.5 py-1 text-[10.5px] cb-bg-success-soft cb-text-success border-b border-[color:var(--cb-border)]">
          {statusMsg}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
        {visible.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-[var(--cb-ink-muted)] py-6">
            <CheckCircle2 className="w-7 h-7 cb-text-success opacity-80" />
            <div className="text-xs font-semibold text-[var(--cb-ink)]">画布无异常</div>
            <div className="text-[11px]">
              已检查 {doc.nodes.length} 个分子与 {doc.edges.length} 条反应边，未发现价态、重叠、失配或混用冲突。
            </div>
          </div>
        ) : (
          visible.map((issue) => {
            const Icon = issue.severity === 'error' ? AlertOctagon : AlertTriangle;
            const iconColor = issue.severity === 'error' ? 'cb-text-danger' : 'cb-text-warn';
            return (
              <div
                key={issue.id}
                onMouseEnter={() => {
                  if (issue.atomIds?.length) setHighlightedAtomIds(issue.atomIds);
                }}
                onMouseLeave={() => {
                  if (issue.atomIds?.length) setHighlightedAtomIds([]);
                }}
                onClick={() => {
                  if (issue.nodeId) requestCanvasFocusNode(issue.nodeId);
                }}
                style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
                className="border p-2 flex items-start gap-2 hover:border-[color:var(--cb-ink)]/45 transition-colors cursor-pointer"
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${iconColor}`} />
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[10px] px-1 py-0 border border-[color:var(--cb-border)] text-[var(--cb-ink-muted)] shrink-0">
                      {issue.category}
                    </span>
                    <span className="font-semibold text-[11px] truncate">{issue.title}</span>
                  </div>
                  <div className="text-[10.5px] text-[var(--cb-ink-muted)] leading-snug break-words">
                    {issue.reason}
                  </div>
                </div>
                {issue.fixLabel && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleRunFix(issue);
                    }}
                    className="cb-btn-crisp px-1.5 py-0.5 text-[10px] shrink-0"
                  >
                    {issue.fixLabel}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      <div
        style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        className="px-2.5 py-1 border-t text-[10px] text-[var(--cb-ink-muted)] flex items-center gap-1.5 shrink-0"
      >
        <ShieldCheck className="w-3 h-3 shrink-0" />
        仅提示需修复问题：价态 · 重原子重叠 · 未配平 · 同锅高危冲突
      </div>
    </div>
  );
};
