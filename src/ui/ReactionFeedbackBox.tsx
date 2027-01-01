import React, { useEffect, useState } from 'react';
import { Bug, Camera, Check, Copy, ExternalLink, Loader2, RefreshCw, Send, X } from 'lucide-react';
import {
  buildReactionBugReport,
  collectReactionFeedbackInput,
  copyTextSafely,
  submitReactionBugReport,
} from '../services/reactionFeedback';
import { captureAppScreenshotDataUrl, type CapturedScreenshot } from '../services/feedbackCapture';
import type { CanvasNode, ReactionEdge } from '../kernel/types';
import { useWorkspaceStore, type WorkspaceState } from '../store/useWorkspaceStore';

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

export const ReactionFeedbackBox: React.FC<ReactionFeedbackBoxProps> = (props) => {
  const { activeReportEdge, lastSandboxReport, onClose } = props;
  const [feedbackNote, setFeedbackNote] = useState('');
  const [includeScreenshot, setIncludeScreenshot] = useState(false);
  const [capturingShot, setCapturingShot] = useState(false);
  const [screenshot, setScreenshot] = useState<CapturedScreenshot | null>(null);
  const [screenshotErr, setScreenshotErr] = useState<string | null>(null);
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
    setScreenshot(null);
    setScreenshotErr(null);
  }, [activeReportEdge?.id, lastSandboxReport.title]);

  const runScreenshotCapture = async () => {
    setCapturingShot(true);
    setScreenshotErr(null);
    const res = await captureAppScreenshotDataUrl();
    setCapturingShot(false);
    if ('dataUrl' in res) {
      setScreenshot(res);
    } else {
      setScreenshot(null);
      setScreenshotErr(res.error);
    }
  };

  const handleToggleScreenshot = async (checked: boolean) => {
    setIncludeScreenshot(checked);
    if (!checked) {
      setScreenshot(null);
      setScreenshotErr(null);
      return;
    }
    await runScreenshotCapture();
  };

  const buildInputAsync = async () => {
    let shotUrl = includeScreenshot ? screenshot?.dataUrl ?? null : null;
    if (includeScreenshot && !shotUrl && !capturingShot) {
      const res = await captureAppScreenshotDataUrl();
      if ('dataUrl' in res) {
        setScreenshot(res);
        shotUrl = res.dataUrl;
      }
    }
    const ws = useWorkspaceStore.getState();
    return collectReactionFeedbackInput({
      ...props,
      displaySettings: {
        hydrogenDisplayMode: ws.hydrogenDisplayMode,
        superatomMode: `${ws.enabledSuperatoms.length}`,
        aromaticityStyle: ws.aromaticityDisplayStyle,
        showDelocalizedPi: ws.showDelocalizedPi,
        strokeWidthScale: ws.bondStrokeWidth,
      },
      userNote: feedbackNote,
      screenshotDataUrl: shotUrl,
    });
  };

  const handleSubmit = async () => {
    if (feedbackSubmitting) return;
    setFeedbackSubmitting(true);
    setFeedbackStatus(null);
    const res = await submitReactionBugReport(await buildInputAsync());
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
    const built = buildReactionBugReport(await buildInputAsync());
    if (await copyTextSafely(built.markdown)) {
      setFeedbackCopied(true);
      window.setTimeout(() => setFeedbackCopied(false), 1800);
    }
  };

  const handleOpenGithub = async () => {
    const built = buildReactionBugReport(await buildInputAsync());
    window.open(built.githubIssueUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      data-feedback-ignore="true"
      className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] p-2.5 space-y-2 text-[calc(0.6875rem*var(--cb-text-scale))]"
    >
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
      {lastSandboxReport.isStage2Running && (
        <div className="rounded cb-tone-warn border px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))]">
          后台验证引擎仍在计算中，建议等几秒后再提交，以便附带完整 AI 候选与热力学结果。
        </div>
      )}
      <textarea
        rows={2}
        value={feedbackNote}
        onChange={(e) => setFeedbackNote(e.target.value)}
        placeholder="哪里不对或期望什么产物？（选填，可直接点击提交）"
        className="w-full px-2 py-1 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink)] resize-y"
      />
      <label className="flex items-center gap-1.5 cursor-pointer select-none text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink)]">
        <input
          type="checkbox"
          checked={includeScreenshot}
          onChange={(e) => void handleToggleScreenshot(e.target.checked)}
          className="rounded border-[color:var(--cb-border)]"
        />
        <Camera className="w-3 h-3 shrink-0 text-[var(--cb-ink-muted)]" />
        <span>附带当前界面截图（勾选后预览，仅用于复现显示内容）</span>
      </label>
      {includeScreenshot && (
        <div className="rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] p-1.5 space-y-1">
          {capturingShot ? (
            <div className="flex items-center gap-1.5 text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
              <Loader2 className="w-3 h-3 animate-spin" />
              正在截取当前界面…
            </div>
          ) : screenshot ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[calc(0.5625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                <span>{`预览 ${screenshot.width}×${screenshot.height} · ${Math.max(1, Math.round(screenshot.byteSize / 1024))} KB`}</span>
                <button
                  type="button"
                  onClick={() => void runScreenshotCapture()}
                  className="inline-flex items-center gap-0.5 hover:text-[var(--cb-ink)]"
                >
                  <RefreshCw className="w-2.5 h-2.5" />
                  重拍
                </button>
              </div>
              <img
                src={screenshot.dataUrl}
                alt="界面截图预览"
                className="w-full max-h-28 object-contain rounded border border-[color:var(--cb-border)]"
              />
            </div>
          ) : (
            <div className="text-[calc(0.625rem*var(--cb-text-scale))] cb-text-warn">
              {screenshotErr ? `截图失败（${screenshotErr}），仍会附带完整界面文字快照。` : '尚未生成截图'}
            </div>
          )}
        </div>
      )}
      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] leading-snug">
        自动附带：全部可见面板内容、反应物/催化剂/溶剂/候选产物、热力学与能垒、画布物种及内部运行日志
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={feedbackSubmitting || capturingShot}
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
