import React, { useEffect, useState } from 'react';
import { Bug, Check, Copy, ExternalLink, Loader2, Send, X } from 'lucide-react';
import {
  buildReactionBugReport,
  copyTextSafely,
  submitReactionBugReport,
  type FeedbackSpeciesItem,
  type ReactionFeedbackInput,
} from '../services/reactionFeedback';
import { graphToSmilesWorker } from '../services/oclWorkerClient';
import { computeSummary } from '../kernel/localKernel';
import { stripFormulaSuffixFromTitle } from '../kernel/physicalStateEngine';
import type { CanvasNode, ReactionEdge } from '../kernel/types';
import type { WorkspaceState } from '../store/useWorkspaceStore';

interface ReactionFeedbackBoxProps {
  activeReportEdge: ReactionEdge | null;
  lastSandboxReport: NonNullable<WorkspaceState['lastSandboxReport']>;
  nodeMap: Map<string, CanvasNode>;
  sandboxConditions: WorkspaceState['sandboxConditions'];
  effectiveReportTitle: string;
  effectiveReportSummary: string;
  activeReportThermo?: WorkspaceState['edgeThermoById'][string];
  reactionT5Ready: boolean;
  graphEditOnnxReady: boolean;
  xtbReady: boolean;
  locale: string;
  onClose: () => void;
}

export const ReactionFeedbackBox: React.FC<ReactionFeedbackBoxProps> = ({
  activeReportEdge,
  lastSandboxReport,
  nodeMap,
  sandboxConditions,
  effectiveReportTitle,
  effectiveReportSummary,
  activeReportThermo,
  reactionT5Ready,
  graphEditOnnxReady,
  xtbReady,
  locale,
  onClose,
}) => {
  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackCopied, setFeedbackCopied] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState<{
    kind: 'ok' | 'err';
    id?: number;
    issueUrl?: string | null;
    githubIssueUrl?: string;
    copiedFallback?: boolean;
    error?: string;
  } | null>(null);

  useEffect(() => {
    setFeedbackStatus(null);
    setFeedbackCopied(false);
  }, [activeReportEdge?.id, lastSandboxReport.title]);

  const buildPayloadAsync = async (): Promise<ReactionFeedbackInput> => {
    const cond = lastSandboxReport.conditionsUsed ?? sandboxConditions;
    const safeSmiles = async (graph: CanvasNode['graph'] | undefined): Promise<string | undefined> => {
      if (!graph || graph.atoms.length === 0) return undefined;
      try {
        const s = await graphToSmilesWorker(graph);
        return s ? s.trim() : undefined;
      } catch {
        return undefined;
      }
    };
    const reactants: FeedbackSpeciesItem[] = activeReportEdge
      ? await Promise.all(
          activeReportEdge.reactants.map(async (r) => {
            const n = nodeMap.get(r.node_id);
            const sum = n?.graph ? computeSummary(n.graph) : null;
            return {
              title: stripFormulaSuffixFromTitle(n?.title || r.node_id),
              formula: sum?.formula,
              smiles: await safeSmiles(n?.graph),
              coeff: r.coeff,
              charge: sum?.net_charge ?? undefined,
            };
          })
        )
      : await Promise.all(
          (lastSandboxReport.stage1ReactantIds ?? []).map(async (rid) => {
            const n = nodeMap.get(rid);
            const sum = n?.graph ? computeSummary(n.graph) : null;
            return {
              title: stripFormulaSuffixFromTitle(n?.title || rid),
              formula: sum?.formula,
              smiles: await safeSmiles(n?.graph),
              charge: sum?.net_charge ?? undefined,
            };
          })
        );
    const products: FeedbackSpeciesItem[] =
      activeReportEdge && activeReportEdge.products.length > 0
        ? await Promise.all(
            activeReportEdge.products.map(async (p) => {
              const n = nodeMap.get(p.node_id);
              const sum = n?.graph ? computeSummary(n.graph) : null;
              return {
                title: stripFormulaSuffixFromTitle(n?.title || p.node_id),
                formula: sum?.formula,
                smiles: await safeSmiles(n?.graph),
                coeff: p.coeff,
                charge: sum?.net_charge ?? undefined,
              };
            })
          )
        : await Promise.all(
            (lastSandboxReport.stage1Products ?? []).map(async (p) => ({
              title: stripFormulaSuffixFromTitle(p.title),
              formula: p.formula,
              smiles: await safeSmiles(p.graph),
            }))
          );
    const eqLeft = reactants.map((r) => `${r.coeff && r.coeff > 1 ? `${r.coeff} ` : ''}${r.title}`).join(' + ');
    const eqRight = products.map((p) => `${p.coeff && p.coeff > 1 ? `${p.coeff} ` : ''}${p.title}`).join(' + ');
    const s2 = lastSandboxReport.stage2Report;
    return {
      reactionTitle: effectiveReportTitle || 'Untitled Reaction',
      equation: `${eqLeft || '(none)'} -> ${eqRight || '(pending)'}`,
      reactants,
      products,
      conditions: {
        solvent: cond.solvent,
        tempK: cond.tempK,
        pressureBar: cond.pressureBar ?? undefined,
        wavelengthNm: cond.wavelengthNm ?? undefined,
        reagentsText: activeReportEdge?.reagents_text || lastSandboxReport.stage1ReagentsText,
      },
      thermo: {
        deltaGKjMol: s2?.deltaGKjMol ?? activeReportThermo?.deltaGKjMol ?? null,
        deltaGSource: s2?.deltaGSource ?? activeReportThermo?.source ?? null,
        stage1DeltaGKjMol: lastSandboxReport.stage1DeltaGKjMol ?? null,
        deltaGDaggerKjMol: lastSandboxReport.deltaGDaggerKjMol ?? null,
        barrierSource: lastSandboxReport.barrierSource ?? null,
        confidenceTier: lastSandboxReport.confidenceTier ?? null,
        participatingTracks: s2?.participatingTracks ?? [],
      },
      summary: effectiveReportSummary || '',
      stage2Details: s2?.details ?? [],
      aiCandidates: (s2?.aiCandidates ?? []).slice(0, 5).map((c) => ({
        smiles: c.smiles,
        displayLabel: c.displayLabel,
        score: c.score,
        deltaGKjMol: c.deltaGKjMol,
        deltaGSource: c.deltaGSource,
        deltaGDaggerKjMol: c.deltaGDaggerKjMol,
        barrierSource: c.barrierSource,
        tracks: c.tracks,
        atomMismatchWarning: c.atomMismatchWarning,
      })),
      engines: { reactionT5Ready, graphEditOnnxReady, xtbReady },
      locale,
      userNote: feedbackNote,
    };
  };

  const handleSubmit = async () => {
    if (feedbackSubmitting) return;
    setFeedbackSubmitting(true);
    setFeedbackStatus(null);
    const res = await submitReactionBugReport(await buildPayloadAsync());
    setFeedbackSubmitting(false);
    if (res.ok) {
      setFeedbackStatus({
        kind: 'ok',
        id: res.id,
        issueUrl: res.issueUrl,
        githubIssueUrl: res.githubIssueUrl,
      });
      setFeedbackNote('');
    } else {
      setFeedbackStatus({
        kind: 'err',
        copiedFallback: res.copiedFallback,
        githubIssueUrl: res.githubIssueUrl,
        error: res.error,
      });
    }
  };

  const handleCopy = async () => {
    const built = buildReactionBugReport(await buildPayloadAsync());
    if (await copyTextSafely(built.markdown)) {
      setFeedbackCopied(true);
      window.setTimeout(() => setFeedbackCopied(false), 1800);
    }
  };

  const handleOpenGithub = async () => {
    const built = buildReactionBugReport(await buildPayloadAsync());
    window.open(built.githubIssueUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] p-2.5 space-y-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 font-semibold text-[var(--cb-ink)]">
          <Bug className="w-3.5 h-3.5 cb-text-danger" />
          反馈反应计算错误
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-0.5 rounded hover:bg-[var(--cb-surface)] text-[var(--cb-ink-muted)]"
          title="关闭"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
      <textarea
        rows={2}
        value={feedbackNote}
        onChange={(e) => setFeedbackNote(e.target.value)}
        placeholder="哪里不对或期望什么产物？（选填，可直接点击提交）"
        className="w-full px-2 py-1 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink)] resize-y"
      />
      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] leading-snug">
        将自动附带当前版本号、反应物/产物信息、条件、热力学与审计日志
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={feedbackSubmitting}
          className="cb-btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold disabled:opacity-60"
        >
          {feedbackSubmitting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
          {feedbackSubmitting ? '提交中…' : '一键提交反馈'}
        </button>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-1 rounded"
        >
          {feedbackCopied ? <Check className="w-3 h-3 cb-text-success" /> : <Copy className="w-3 h-3" />}
          {feedbackCopied ? '已复制' : '复制报告'}
        </button>
        <button
          type="button"
          onClick={() => void handleOpenGithub()}
          className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-1 rounded"
        >
          <ExternalLink className="w-3 h-3" />
          GitHub
        </button>
      </div>
      {feedbackStatus?.kind === 'ok' && (
        <div className="rounded cb-tone-success border px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))] flex flex-wrap items-center gap-1.5">
          <span>{`已提交反馈 #${feedbackStatus.id ?? 0}，感谢协助改进！`}</span>
          {feedbackStatus.issueUrl && (
            <a href={feedbackStatus.issueUrl} target="_blank" rel="noopener noreferrer" className="underline font-mono">
              查看 Issue
            </a>
          )}
        </div>
      )}
      {feedbackStatus?.kind === 'err' && (
        <div className="rounded cb-tone-warn border px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))] space-y-1">
          <div>
            {feedbackStatus.copiedFallback
              ? '在线提交暂不可用，已自动复制完整报告，可点击「GitHub」一键粘贴提交。'
              : '在线提交暂不可用，请点击「复制报告」或「GitHub」提交。'}
          </div>
        </div>
      )}
    </div>
  );
};
