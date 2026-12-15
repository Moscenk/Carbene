import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FlaskConical,
  Loader2,
  Power,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  checkReagentCompatibility,
  parseReagentsInput,
} from '../kernel/reagentSafety';
import { graphToSmilesWorker } from '../services/oclWorkerClient';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export const ReactionPredictModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showPredictModal);
  const setOpen = useWorkspaceStore((s) => s.setShowPredictModal);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);

  const reactionModelEnabled = useWorkspaceStore((s) => s.reactionModelEnabled);
  const setReactionModelEnabled = useWorkspaceStore((s) => s.setReactionModelEnabled);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const refreshReactionModelStatus = useWorkspaceStore((s) => s.refreshReactionModelStatus);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const runOfflineReactionPrediction = useWorkspaceStore((s) => s.runOfflineReactionPrediction);
  const materializePredictedProduct = useWorkspaceStore((s) => s.materializePredictedProduct);
  const isPredictingReaction = useWorkspaceStore((s) => s.isPredictingReaction);
  const lastPrediction = useWorkspaceStore((s) => s.lastReactionPrediction);
  const predictModalSeed = useWorkspaceStore((s) => s.predictModalSeed);

  const [reactantSmiles, setReactantSmiles] = useState('');
  const [reagentInput, setReagentInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  useEffect(() => {
    if (!open) return;
    void refreshReactionModelStatus();
    if (predictModalSeed && predictModalSeed.reactantSmiles) {
      setReactantSmiles(predictModalSeed.reactantSmiles);
      if (predictModalSeed.reagentText) setReagentInput(predictModalSeed.reagentText);
      return;
    }
    if (activeNode && activeNode.graph.atoms.length > 0) {
      void graphToSmilesWorker(activeNode.graph)
        .then((smi) => setReactantSmiles(smi))
        .catch(() => setReactantSmiles(''));
    }
  }, [open, activeNode, predictModalSeed, refreshReactionModelStatus]);

  const parsedReagents = useMemo(() => parseReagentsInput(reagentInput), [reagentInput]);
  const conflicts = useMemo(() => checkReagentCompatibility(reagentInput), [reagentInput]);
  const hasHighHazard = conflicts.some((c) => c.severity === 'error');

  if (!open) return null;

  const handlePredict = async () => {
    setLocalError(null);
    if (!reactantSmiles.trim()) {
      setLocalError('请先选中一个分子节点，或手动输入反应物 SMILES');
      return;
    }
    try {
      const reagentSmiles = parsedReagents.smilesList.join('.');
      await runOfflineReactionPrediction(reactantSmiles.trim(), reagentSmiles);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    }
  };



  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              纯离线反应预测（ReactionT5v2-forward）
            </h2>
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
              MIT · 默认关闭
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          {/* 1. 功能总开关 + 模型状态（默认关闭，按需下载） */}
          <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                  启用离线反应预测模块
                  <span
                    className={`text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded ${
                      reactionModelEnabled
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {reactionModelEnabled ? '已开启' : '已关闭（默认）'}
                  </span>
                </div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 mt-0.5">
                  本体安装包不含任何 AI 权重；开启并下载到本地目录后，所有预测严格断网在本地运行。
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReactionModelEnabled(!reactionModelEnabled)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                  reactionModelEnabled
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {reactionModelEnabled ? '点击关闭' : '启用模块'}
              </button>
            </div>

            {reactionModelStatus && (() => {
              const reactionReady = Boolean(
                reactionModelStatus.installed &&
                  reactionModelStatus.pythonAvailable &&
                  reactionModelStatus.scriptFound &&
                  reactionModelStatus.depsOk
              );
              return (
                <div className="pt-2 border-t border-slate-800/80 text-[calc(0.6875rem*var(--cb-text-scale))] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300 flex items-center gap-1.5">
                      {reactionReady ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      {reactionModelStatus.message}
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshReactionModelStatus()}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200"
                    >
                      <RefreshCw className="w-3 h-3" />
                      刷新
                    </button>
                  </div>
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-500 break-all">
                    权重目录：{reactionModelStatus.modelDir}
                  </div>

                  {!reactionReady && (
                    <div className="pt-1.5 flex items-center justify-between gap-2">
                      <span className="text-slate-400">
                        引擎安装、Python 依赖与权重下载已统一至「计算引擎中心」管理
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          openEnginesModal();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white text-xs font-medium"
                      >
                        <Download className="w-3.5 h-3.5" />
                        前往引擎中心安装配置
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* 2. 反应物 + 试剂输入与互斥体检 */}
          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">
                反应物 SMILES（已自动从当前选中节点「{activeNode?.title ?? '无'}」提取，也可手改）
              </label>
              <input
                value={reactantSmiles}
                onChange={(e) => setReactantSmiles(e.target.value)}
                placeholder="例如：CC(=O)OC 或 任意非预设复杂分子 SMILES"
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100 outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">
                试剂 / 条件（支持中文名、化学式或 SMILES，多个试剂用逗号隔开）
              </label>
              <input
                value={reagentInput}
                onChange={(e) => setReagentInput(e.target.value)}
                placeholder="例如：NaOH, H2O  或  NaBH4, MeOH  或  PCl3"
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500"
              />
              {parsedReagents.smilesList.length > 0 && (
                <div className="mt-1 text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-500">
                  解析为试剂 SMILES：{parsedReagents.smilesList.join('.')}
                </div>
              )}
            </div>

            {/* 确定性危险性分级预警（仅提示 NFPA 704 / GHS 分级，不阻止计算） */}
            {conflicts.map((c, i) => (
              <div
                key={i}
                className={`rounded-lg border p-2.5 text-xs space-y-1 ${
                  c.severity === 'error'
                    ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
                    : 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                }`}
              >
                <div className="font-semibold flex items-center justify-between gap-2 flex-wrap">
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {c.title}
                  </span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono px-1.5 py-0.5 rounded bg-black/30 border border-current/25">
                    {c.hazardClassLabel}
                  </span>
                </div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] opacity-90 leading-relaxed">{c.detail}</div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-sky-300">建议：{c.suggestion}</div>
              </div>
            ))}

            {localError && (
              <div className="rounded-md bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
                {localError}
              </div>
            )}

            <button
              type="button"
              disabled={
                !reactionModelEnabled ||
                !(
                  reactionModelStatus?.installed &&
                  reactionModelStatus?.pythonAvailable &&
                  reactionModelStatus?.scriptFound &&
                  reactionModelStatus?.depsOk
                ) ||
                isPredictingReaction
              }
              onClick={() => void handlePredict()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-white text-xs font-semibold transition-colors"
            >
              {isPredictingReaction ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {isPredictingReaction
                ? '本地 ReactionT5v2-forward 断网推理中…'
                : hasHighHazard
                  ? '已标注高危预警 · 照常运行离线反应预测'
                  : '运行纯离线反应预测（Top-5 候选产物）'}
            </button>
          </div>

          {/* 3. Top-5 预测结果列表：一键生成 3D + 规范 2D 产物节点 */}
          {lastPrediction && lastPrediction.candidates.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  预测候选产物（耗时 {lastPrediction.elapsedMs} ms · 纯离线）
                </span>
                <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                  点击任意候选即自动生成规范 2D（72 px）+ 真实 3D 构象
                </span>
              </div>
              <div className="space-y-1.5">
                {lastPrediction.candidates.map((cand, idx) => (
                  <div
                    key={cand.smiles}
                    className="flex items-center justify-between gap-3 rounded-lg bg-slate-950 border border-slate-800 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                          Top {idx + 1}
                        </span>
                        <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-emerald-300">
                          置信分 {(cand.score * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-200 truncate mt-1">
                        {cand.smiles}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void materializePredictedProduct(
                          cand.smiles,
                          reagentInput.trim() || 'ReactionT5v2-forward',
                          cand.score
                        );
                        setOpen(false);
                      }}
                      className="shrink-0 px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium"
                    >
                      生成产物节点
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
