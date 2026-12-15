import React, { useEffect, useState } from 'react';
import { Check, Cpu, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { isReactionModelReady, isTauriRuntime } from '../kernel/kernelBridge';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

/** 下载进度条：下载中显示百分比与已下载体积，解压/配置中显示阶段文案 */
function DownloadProgressBar({
  progress,
}: {
  progress?: { downloaded: number; total: number; phase: string };
}) {
  if (!progress || progress.phase === 'done') return null;
  const { downloaded, total, phase } = progress;
  const pct = total > 0 ? Math.min(100, (downloaded / total) * 100) : null;
  const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
  const phaseLabel =
    phase === 'extracting'
      ? '正在解压…'
      : phase === 'installing-python'
        ? '正在部署独立内嵌 Python 与 onnxruntime…'
        : pct === null
          ? `已下载 ${mb(downloaded)} MB`
          : `已下载 ${mb(downloaded)} / ${mb(total)} MB`;

  return (
    <div className="w-full space-y-1">
      <div className="flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
        <span>{phaseLabel}</span>
        {pct !== null && phase === 'downloading' && <span>{pct.toFixed(0)}%</span>}
      </div>
      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${
            phase === 'downloading' ? 'bg-sky-500' : 'bg-amber-500 animate-pulse'
          }`}
          style={{ width: phase === 'downloading' ? `${pct ?? 5}%` : '100%' }}
        />
      </div>
    </div>
  );
}

export const LocalEnginesModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showEnginesModal);
  const setOpen = useWorkspaceStore((s) => s.setShowEnginesModal);

  const reactionModelEnabled = useWorkspaceStore((s) => s.reactionModelEnabled);
  const setReactionModelEnabled = useWorkspaceStore((s) => s.setReactionModelEnabled);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const refreshReactionModelStatus = useWorkspaceStore((s) => s.refreshReactionModelStatus);
  const downloadOfflineReactionModel = useWorkspaceStore((s) => s.downloadOfflineReactionModel);
  const downloadInt8Model = useWorkspaceStore((s) => s.downloadInt8Model);
  const installOfflineReactionDeps = useWorkspaceStore((s) => s.installOfflineReactionDeps);
  const isDownloadingModel = useWorkspaceStore((s) => s.isDownloadingModel);
  const isInstallingReactionDeps = useWorkspaceStore((s) => s.isInstallingReactionDeps);
  const pythonCustomPath = useWorkspaceStore((s) => s.pythonCustomPath);
  const setPythonCustomPath = useWorkspaceStore((s) => s.setPythonCustomPath);
  const reactionModelDir = useWorkspaceStore((s) => s.reactionModelDir);
  const setReactionModelDir = useWorkspaceStore((s) => s.setReactionModelDir);

  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const xtbCustomPath = useWorkspaceStore((s) => s.xtbCustomPath);
  const obabelCustomPath = useWorkspaceStore((s) => s.obabelCustomPath);
  const setXtbCustomPath = useWorkspaceStore((s) => s.setXtbCustomPath);
  const setObabelCustomPath = useWorkspaceStore((s) => s.setObabelCustomPath);
  const refreshCapabilities = useWorkspaceStore((s) => s.refreshCapabilities);
  const downloadXtbEngine = useWorkspaceStore((s) => s.downloadXtbEngine);
  const isDownloadingXtb = useWorkspaceStore((s) => s.isDownloadingXtb);
  const downloadProgress = useWorkspaceStore((s) => s.downloadProgress);

  const portableInfo = useWorkspaceStore((s) => s.portableInfo);
  const activatePortableMode = useWorkspaceStore((s) => s.activatePortableMode);
  const exportAppConfig = useWorkspaceStore((s) => s.exportAppConfig);
  const importAppConfig = useWorkspaceStore((s) => s.importAppConfig);

  const isDesktop = isTauriRuntime();
  const [isDownloadingInt8, setIsDownloadingInt8] = useState(false);
  const [showExperimental, setShowExperimental] = useState(false);
  const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);
  const [xtbMirror, setXtbMirror] = useState('');
  const [hfMirror, setHfMirror] = useState('');
  const [pipMirror, setPipMirror] = useState('');

  useEffect(() => {
    if (!open) return;
    void refreshCapabilities();
    void refreshReactionModelStatus();
  }, [open, refreshCapabilities, refreshReactionModelStatus]);

  if (!open) return null;

  const flash = (msg: string) => {
    setNotice({ text: msg, kind: 'ok' });
    window.setTimeout(() => setNotice(null), 3200);
  };
  const flashError = (msg: string) => setNotice({ text: msg, kind: 'error' });

  const reactionReady = isReactionModelReady(reactionModelStatus);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-4"
      onMouseDown={() => setOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl text-slate-100 overflow-hidden flex flex-col max-h-[86vh]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-400" />
            <span className="text-xs font-semibold text-slate-100">
              本地计算引擎与组件管理
            </span>
            <span className="cb-pill-accent px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono">
              GFN2-xTB · ReactionT5v2 · OpenBabel
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3 text-xs">
          {notice && (
            <div
              className={`px-3 py-2 rounded-md border flex items-start gap-1.5 ${
                notice.kind === 'error'
                  ? 'cb-pill-danger'
                  : 'cb-pill-success'
              }`}
            >
              {notice.kind === 'error' ? (
                <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : (
                <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              )}
              <span className="flex-1 break-words">{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="shrink-0 opacity-70 hover:opacity-100"
                title="关闭"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* 内置化学内核 */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">内置化学内核 (Rust)</span>
              <span className="cb-pill-success px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))]">
                已内置
              </span>
            </div>
            <p className="text-slate-400">
              弯箭头推演、投料收率计算、电荷分析、Hückel 芳香性判定、Mol/SDF 解析与 Smart-PNG 导出。
            </p>
          </div>

          {/* GFN2-xTB 量化引擎 */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">GFN2-xTB 量化引擎</span>
              <span
                className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  capabilities?.xtb.available ? 'cb-pill-success' : 'cb-pill-warn'
                }`}
              >
                {capabilities?.xtb.available ? '已就绪' : '待安装'}
              </span>
            </div>
            <p className="text-slate-400">{capabilities?.xtb.message ?? '正在检测 xTB 引擎…'}</p>
            <input
              type="text"
              value={xtbCustomPath}
              onChange={(e) => setXtbCustomPath(e.target.value)}
              placeholder="可选：手动指定本机 xtb.exe 路径（留空优先搜索 <程序目录>/sidecar 与 data/binaries）"
              className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
            />
            {isDesktop && !capabilities?.xtb.available && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={xtbMirror}
                    onChange={(e) => setXtbMirror(e.target.value)}
                    placeholder="可选 GitHub 镜像前缀（如 https://ghfast.top，留空直连）"
                    className="flex-1 min-w-[180px] px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  />
                  <button
                    type="button"
                    disabled={isDownloadingXtb}
                    onClick={() => {
                      setNotice(null);
                      void downloadXtbEngine(xtbMirror.trim() || undefined)
                        .then(() => flash('GFN2-xTB 已下载并安装就绪'))
                        .catch((err: unknown) =>
                          flashError(err instanceof Error ? err.message : String(err))
                        );
                    }}
                    className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    {isDownloadingXtb ? '正在下载解压 xTB…' : '一键下载安装 GFN2-xTB (v6.8.0)'}
                  </button>
                </div>
                {isDownloadingXtb && <DownloadProgressBar progress={downloadProgress['xtb']} />}
              </div>
            )}
          </div>

          {/* ReactionT5v2-forward 离线反应预测 */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-100">
                ReactionT5v2-forward 离线反应预测（MIT）
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReactionModelEnabled(!reactionModelEnabled)}
                  className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
                    reactionModelEnabled
                      ? 'cb-pill-success'
                      : 'cb-btn-secondary'
                  }`}
                >
                  {reactionModelEnabled ? '已启用' : '已关闭'}
                </button>
                <span
                  className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                    reactionReady ? 'cb-pill-success' : 'cb-pill-warn'
                  }`}
                >
                  {reactionReady
                    ? '已就绪'
                    : reactionModelStatus?.installed
                      ? '环境待补齐'
                      : '待安装'}
                </span>
              </div>
            </div>
            <p className="text-slate-400">
              {reactionModelStatus?.message ?? '正在检测 Python 与模型状态…'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={pythonCustomPath}
                onChange={(e) => setPythonCustomPath(e.target.value)}
                placeholder="可选：自定义 Python 路径（留空优先使用内嵌 sidecar/python）"
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
              />
              <input
                type="text"
                value={reactionModelDir}
                onChange={(e) => setReactionModelDir(e.target.value)}
                placeholder="可选：自定义模型目录（留空自动探测 sidecar 与 data/models）"
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
              />
            </div>

            {/* 模型已安装但缺运行环境时，提供一键补齐独立内嵌 Python + onnxruntime + tokenizers */}
            {isDesktop && reactionModelStatus?.installed && !reactionReady && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={pipMirror}
                  onChange={(e) => setPipMirror(e.target.value)}
                  placeholder="可选 PyPI 镜像（如 https://pypi.tuna.tsinghua.edu.cn/simple）"
                  className="flex-1 min-w-[180px] px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                />
                <button
                  type="button"
                  disabled={isInstallingReactionDeps}
                  onClick={() => {
                    setNotice(null);
                    void installOfflineReactionDeps(pipMirror.trim() || undefined)
                      .then(() => flash('独立内嵌 Python 与 ONNX 推理依赖已安装完成'))
                      .catch((err: unknown) =>
                        flashError(err instanceof Error ? err.message : String(err))
                      );
                  }}
                  className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  {isInstallingReactionDeps
                    ? '正在部署 Python 与依赖…'
                    : '一键补齐独立 Python + ONNX 依赖'}
                </button>
              </div>
            )}

            {isDesktop && !reactionModelStatus?.installed && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isDownloadingInt8}
                    onClick={() => {
                      setNotice(null);
                      setIsDownloadingInt8(true);
                      void downloadInt8Model(hfMirror.trim() || undefined)
                        .then(() => flash('ReactionT5 INT8 模型与独立推理环境已就绪，可全程离线预测'))
                        .catch((err: unknown) =>
                          flashError(err instanceof Error ? err.message : String(err))
                        )
                        .finally(() => setIsDownloadingInt8(false));
                    }}
                    className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    {isDownloadingInt8
                      ? '正在下载安装 ReactionT5 INT8…'
                      : '一键下载安装 ReactionT5 INT8（192 MB）'}
                  </button>
                  <span className="cb-pill-success px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))]">
                    推荐 · 自动配置独立 Python + onnxruntime
                  </span>
                </div>
                <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                  体积为 PyTorch 版（758 MB）的四分之一，CPU 推理快约 6 倍且 Top-1 结果一致；
                  无需本机预装 Python 或 PyTorch/CUDA，缺失时自动部署独立 Embeddable Python + onnxruntime + tokenizers。
                </p>
                {isDownloadingInt8 && (
                  <DownloadProgressBar progress={downloadProgress['t5-int8']} />
                )}
                <input
                  type="text"
                  value={hfMirror}
                  onChange={(e) => setHfMirror(e.target.value)}
                  placeholder="可选 GitHub 加速前缀（如 https://ghfast.top，留空直连）"
                  className="w-full px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                />

                {/* 实验性路径：完整 PyTorch FP32 权重 */}
                <button
                  type="button"
                  onClick={() => setShowExperimental((v) => !v)}
                  className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 hover:text-slate-200 underline decoration-dotted"
                >
                  {showExperimental ? '收起实验性选项' : '实验性：使用完整 PyTorch 权重（⟶）'}
                </button>
                {showExperimental && (
                  <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2">
                    <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-amber-300">
                      需要 758 MB 权重 + 约 1.7 GB 的 torch/transformers 依赖，推理慢约 6 倍，仅在需要微调或排查 INT8 差异时使用。
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={
                          isDownloadingModel ||
                          !reactionModelStatus?.pythonAvailable ||
                          !reactionModelStatus?.depsOk
                        }
                        onClick={() => {
                          setNotice(null);
                          void downloadOfflineReactionModel(hfMirror.trim() || undefined)
                            .then(() => flash('PyTorch 权重已下载并启用'))
                            .catch((err: unknown) =>
                              flashError(err instanceof Error ? err.message : String(err))
                            );
                        }}
                        className="cb-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                      >
                        {isDownloadingModel ? '正在下载…' : '下载 PyTorch 权重（758 MB）'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* OpenBabel 格式转换 */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">OpenBabel 格式转换（可选）</span>
              <span
                className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  capabilities?.obabel.available ? 'cb-pill-success' : 'cb-btn-secondary'
                }`}
              >
                {capabilities?.obabel.available ? '已就绪' : '按需扩展'}
              </span>
            </div>
            <p className="text-slate-400">{capabilities?.obabel.message}</p>
            <input
              type="text"
              value={obabelCustomPath}
              onChange={(e) => setObabelCustomPath(e.target.value)}
              placeholder="可选：手动指定 obabel.exe 路径以支持 .cdx / .cif / .mol2"
              className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
            />
          </div>

          {/* 移动硬盘便携模式与配置迁移 */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">移动硬盘便携模式与配置迁移</span>
              <span
                className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  portableInfo?.isPortable ? 'cb-pill-success' : 'cb-btn-secondary'
                }`}
              >
                {portableInfo?.isPortable ? '便携模式已生效' : '标准安装模式'}
              </span>
            </div>
            <p className="text-slate-400">
              在程序同级放置 <code className="text-slate-200">portable.flag</code> 或{' '}
              <code className="text-slate-200">data/</code> /{' '}
              <code className="text-slate-200">sidecar/</code>{' '}
              目录，即可绿色便携零配置运行，无需写入系统目录。
            </p>
            {portableInfo && (
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-500 break-all">
                当前数据目录：{portableInfo.dataDir}
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              {!portableInfo?.isPortable && (
                <button
                  type="button"
                  onClick={() =>
                    void activatePortableMode().then(() =>
                      flash('已生成 portable.flag 与同级 data/ 目录，重启后生效')
                    )
                  }
                  className="cb-pill-warn px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-medium"
                >
                  一键切换为便携模式
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void exportAppConfig().then(() => flash('已导出 carbene-config.json'))
                }
                className="cb-btn-secondary px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
              >
                导出配置 (.json)
              </button>
              <button
                type="button"
                onClick={() => void importAppConfig().then(() => flash('已导入配置'))}
                className="cb-btn-secondary px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
              >
                导入配置 (.json)
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void Promise.all([refreshCapabilities(), refreshReactionModelStatus()]).then(() =>
                flash('已完成本地计算引擎与离线模型重新探测')
              );
            }}
            className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            重新探测本地计算引擎
          </button>
        </div>
      </div>
    </div>
  );
};
