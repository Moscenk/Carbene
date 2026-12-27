import React, { useEffect, useState } from 'react';
import { Check, Cpu, Download, RefreshCw, Settings, TriangleAlert, X } from 'lucide-react';
import {
  getOnnxSuiteStatus,
  installTier1Kb,
  isReactionModelReady,
  isTauriRuntime,
  type OnnxSuiteStatus,
} from '../kernel/kernelBridge';
import { computeRuntimeEdition, isMobileRuntime } from '../kernel/runtimeEdition';
import { getOnnxModelProvenanceMeta } from '../kernel/webOnnxSuite';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { CbDotText } from './CbChip';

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
            phase === 'downloading' ? 'cb-bg-accent-solid' : 'cb-bg-warn-solid animate-pulse'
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
  const setShowThemeModal = useWorkspaceStore((s) => s.setShowThemeModal);

  const reactionModelEnabled = useWorkspaceStore((s) => s.reactionModelEnabled);
  const setReactionModelEnabled = useWorkspaceStore((s) => s.setReactionModelEnabled);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const refreshReactionModelStatus = useWorkspaceStore((s) => s.refreshReactionModelStatus);
  const reactionModelDir = useWorkspaceStore((s) => s.reactionModelDir);
  const setReactionModelDir = useWorkspaceStore((s) => s.setReactionModelDir);
  const graphEditModelStatus = useWorkspaceStore((s) => s.graphEditModelStatus);
  const refreshGraphEditModelStatus = useWorkspaceStore((s) => s.refreshGraphEditModelStatus);
  const downloadGraphEditModel = useWorkspaceStore((s) => s.downloadGraphEditModel);
  const installObabelEngine = useWorkspaceStore((s) => s.installObabelEngine);

  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const kbSqliteStats = useWorkspaceStore((s) => s.kbSqliteStats);
  const runtimePlatform = useWorkspaceStore((s) => s.runtimePlatform);
  const xtbCustomPath = useWorkspaceStore((s) => s.xtbCustomPath);
  const obabelCustomPath = useWorkspaceStore((s) => s.obabelCustomPath);
  const setXtbCustomPath = useWorkspaceStore((s) => s.setXtbCustomPath);
  const setObabelCustomPath = useWorkspaceStore((s) => s.setObabelCustomPath);
  const refreshCapabilities = useWorkspaceStore((s) => s.refreshCapabilities);
  const downloadXtbEngine = useWorkspaceStore((s) => s.downloadXtbEngine);
  const isDownloadingXtb = useWorkspaceStore((s) => s.isDownloadingXtb);
  const downloadProgress = useWorkspaceStore((s) => s.downloadProgress);
  const storeOnnxSuite = useWorkspaceStore((s) => s.onnxSuiteStatus);
  const downloadingModelKeys = useWorkspaceStore((s) => s.downloadingModelKeys);
  const downloadingModelTier = useWorkspaceStore((s) => s.downloadingModelTier);
  const downloadOnnxModelInBackground = useWorkspaceStore((s) => s.downloadOnnxModelInBackground);
  const downloadOnnxTierInBackground = useWorkspaceStore((s) => s.downloadOnnxTierInBackground);

  const isDesktop = isTauriRuntime();
  const [isDownloadingKb, setIsDownloadingKb] = useState(false);
  const [isDownloadingGe, setIsDownloadingGe] = useState(false);
  const [isInstallingObabel, setIsInstallingObabel] = useState(false);
  const [geLocalPath, setGeLocalPath] = useState('');
  const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);
  const [xtbMirror, setXtbMirror] = useState('');
  const [obabelMirror, setObabelMirror] = useState('');
  const [hfMirror, setHfMirror] = useState('');
  const [onnxSuite, setOnnxSuite] = useState<OnnxSuiteStatus | null>(storeOnnxSuite);
  const [suiteTierTab, setSuiteTierTab] = useState<'all' | 'lite' | 'standard' | 'extended'>('all');
  const [suiteCatFilter, setSuiteCatFilter] = useState<string>('全部');
  const isDownloadingInt8 = downloadingModelKeys.includes('reaction_t5');
  const downloadingSuiteKey = downloadingModelKeys.find((k) => k !== 'reaction_t5') ?? null;
  const downloadingSuiteTier = downloadingModelTier;

  useEffect(() => {
    if (storeOnnxSuite) setOnnxSuite(storeOnnxSuite);
  }, [storeOnnxSuite]);

  useEffect(() => {
    if (!open) return;
    void refreshCapabilities();
    void refreshReactionModelStatus();
    void refreshGraphEditModelStatus();
    void getOnnxSuiteStatus().then(setOnnxSuite).catch(() => {});
  }, [open, refreshCapabilities, refreshReactionModelStatus, refreshGraphEditModelStatus]);

  if (!open) return null;

  const flash = (msg: string) => {
    setNotice({ text: msg, kind: 'ok' });
    window.setTimeout(() => setNotice(null), 3200);
  };
  const flashError = (msg: string) => setNotice({ text: msg, kind: 'error' });

  const reactionReady = isReactionModelReady(reactionModelStatus);
  const edition = computeRuntimeEdition({
    isDesktop,
    isMobile: isMobileRuntime(runtimePlatform),
    capabilities,
    kbSqliteStats,
    reactionModelStatus,
    graphEditModelStatus,
    onnxSuiteStatus: onnxSuite,
  });

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-4"
      onMouseDown={() => setOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl text-slate-100 overflow-hidden flex flex-col max-h-[86vh]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 cb-text-accent" />
            <span className="text-xs font-semibold text-slate-100">
              引擎与组件
            </span>
            <span className="cb-pill-accent px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono">
              <CbDotText text="GFN2-xTB · ReactionT5v2 · OpenBabel" />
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

          {/* 运行形态与补充包分级总览 */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-100">当前运行版本</span>
                {(() => {
                  const platformLabel = edition.id.startsWith('desktop')
                    ? 'Desktop'
                    : edition.id.startsWith('mobile')
                      ? 'Mobile'
                      : 'Web';
                  const tierLabel = edition.id === 'web-demo'
                    ? 'Demo'
                    : edition.id.endsWith('-extended')
                      ? 'Extended'
                      : edition.id.endsWith('-standard')
                        ? 'Standard'
                        : 'Lite';
                  const tierClass =
                    tierLabel === 'Demo'
                      ? 'cb-tier-demo'
                      : tierLabel === 'Extended'
                        ? 'cb-tier-gold'
                        : tierLabel === 'Standard'
                          ? 'cb-tier-silver'
                          : 'cb-tier-bronze';
                  return (
                    <span className="cb-edition-group">
                      <span className="cb-edition-platform px-2 py-0.5 rounded font-mono font-semibold text-[calc(0.6875rem*var(--cb-text-scale))]">
                        {platformLabel}
                      </span>
                      <span className={`${tierClass} px-2 py-0.5 rounded font-mono font-semibold text-[calc(0.6875rem*var(--cb-text-scale))]`}>
                        {tierLabel}
                      </span>
                    </span>
                  );
                })()}
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {edition.shortDesc}
              </span>
            </div>
            {isDesktop && edition.packs.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {edition.packs.map((pack) => (
                  <span
                    key={pack.key}
                    className={`px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-mono inline-flex items-center gap-1 ${
                      pack.installed ? 'cb-pill-success' : 'cb-btn-secondary'
                    }`}
                  >
                    <span className={pack.installed ? 'cb-text-success font-bold' : 'cb-text-danger font-bold'}>
                      {pack.installed ? '✓' : '✗'}
                    </span>
                    <CbDotText text={`${pack.label} · ${pack.detail}`} />
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-slate-400 text-[calc(0.6875rem*var(--cb-text-scale))]">
                Web Demo 已接入 Cloudflare D1 56.7 万物质全库（FTS5 毫秒检索）与 31 个轻量化 ONNX 化学模型（浏览器 Cache Storage 按需缓存、本地 WASM 推理）；完整离线 SQLite、GFN2-xTB 量子引擎与 ReactionT5v2 INT8 大模型可在桌面版中本地运行。
              </p>
            )}
          </div>

          {/* 多档本地 ONNX 模型列表 */}
          {onnxSuite && (() => {
            const allModels = onnxSuite.models;
            const liteMissing = allModels.filter((m) => m.tier === 'lite' && !m.installed).length;
            const stdMissing = allModels.filter((m) => (m.tier === 'lite' || m.tier === 'standard') && !m.installed).length;
            const extGnnMissing = allModels.filter((m) => m.key !== 'reaction_t5' && !m.installed).length;
            const categories = ['全部', ...Array.from(new Set(allModels.map((m) => m.category || '其他')))];
            const filteredModels = allModels.filter((m) => {
              const tierOk = suiteTierTab === 'all' || m.tier === suiteTierTab;
              const catOk = suiteCatFilter === '全部' || (m.category || '其他') === suiteCatFilter;
              return tierOk && catOk;
            });

            const handleDownloadOne = (modelKey: string, modelName: string, _downloadUrl?: string) => {
              if (!isDesktop && modelKey === 'reaction_t5') {
                flashError('ReactionT5v2 INT8（192 MB）仅支持桌面端本地运行');
                return;
              }
              setNotice(null);
              flash(
                isDesktop
                  ? `已启动后台下载 ${modelName}，关闭此窗口不会中断`
                  : `正在缓存 ${modelName} 到浏览器离线存储…`
              );
              void downloadOnnxModelInBackground(modelKey, modelName, hfMirror)
                .then((st) => {
                  if (st) setOnnxSuite(st);
                  flash(`${modelName} 已缓存就绪`);
                })
                .catch((err: unknown) => {
                  flashError(err instanceof Error ? err.message : String(err));
                });
            };

            const handleDownloadTier = (tier: 'lite' | 'standard' | 'extended', label: string) => {
              setNotice(null);
              flash(
                isDesktop
                  ? `已启动后台补齐 ${label}，关闭此窗口仍会继续下载`
                  : `正在批量缓存 ${label} 到浏览器离线存储…`
              );
              void downloadOnnxTierInBackground(tier, label)
                .then((st) => {
                  if (st) {
                    setOnnxSuite(st);
                    flash(`${label} 已全部就绪，当前 ${st.installedCount}/${st.totalCount}`);
                  }
                })
                .catch((err: unknown) => {
                  flashError(err instanceof Error ? err.message : String(err));
                });
            };

            return (
            <div className="bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">
                  本地 ONNX 化学模型
                </span>
                <span className="cb-pill-accent px-2 py-0.5 font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
                  {isDesktop ? '已安装' : '已启用'} {onnxSuite.installedCount}/{onnxSuite.totalCount}
                </span>
              </div>
              <div className="rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-slate-100">能力分层说明：</span>
                <span className="px-1.5 py-0 rounded cb-tone-success border">实测数据</span>
                <span>USPTO / 离线库实测训练</span>
                <span className="px-1.5 py-0 rounded cb-tone-accent border">模板图核</span>
                <span>经典反应族/波谱约束图核</span>
                <span className="px-1.5 py-0 rounded cb-tone-warn border">轻量辅助</span>
                <span>启发式蒸馏初筛与排序参考（以确定性引擎、xTB 与 ReactionT5v2 为准）</span>
              </div>

              {/* 一键分档下载工具栏 */}
              {isDesktop && (liteMissing > 0 || stdMissing > 0 || extGnnMissing > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                  {liteMissing > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(downloadingSuiteTier || downloadingSuiteKey)}
                      onClick={() => handleDownloadTier('lite', 'Lite 16 模型')}
                      className="cb-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.625rem*var(--cb-text-scale))] disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      {downloadingSuiteTier === 'lite' ? '正在下载 Lite…' : <CbDotText text={`一键补齐 Lite · 缺 ${liteMissing}`} />}
                    </button>
                  )}
                  {stdMissing > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(downloadingSuiteTier || downloadingSuiteKey)}
                      onClick={() => handleDownloadTier('standard', 'Standard 24 模型')}
                      className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.625rem*var(--cb-text-scale))] disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      {downloadingSuiteTier === 'standard' ? '正在下载 Standard…' : <CbDotText text={`一键补齐 Standard · 缺 ${stdMissing}`} />}
                    </button>
                  )}
                  {extGnnMissing > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(downloadingSuiteTier || downloadingSuiteKey)}
                      onClick={() => handleDownloadTier('extended', 'Extended 全部 31 GNN')}
                      className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.625rem*var(--cb-text-scale))] disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      {downloadingSuiteTier === 'extended' ? '正在下载全部 GNN…' : <CbDotText text={`一键补齐全部 GNN · 缺 ${extGnnMissing}`} />}
                    </button>
                  )}
                </div>
              )}

              {/* 分档切换 + 领域筛选 */}
              <div className="flex flex-wrap items-center gap-1">
                {([
                  ['all', '全部'],
                  ['lite', 'Lite'],
                  ['standard', 'Standard'],
                  ['extended', 'Extended'],
                ] as const).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSuiteTierTab(key)}
                    className={`px-2 py-0.5 font-mono text-[calc(0.625rem*var(--cb-text-scale))] border ${
                      suiteTierTab === key
                        ? 'cb-pill-accent cb-border-accent-soft font-semibold'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSuiteCatFilter(cat)}
                    className={`px-1.5 py-0.5 text-[calc(0.5625rem*var(--cb-text-scale))] border ${
                      suiteCatFilter === cat
                        ? 'bg-slate-800 border-slate-600 text-slate-100 font-medium'
                        : 'bg-slate-950 border-slate-800/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* 清晰单列可滚动模型列表，完整展示中文说明 */}
              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {filteredModels.map((m) => {
                  const prov = getOnnxModelProvenanceMeta(m.key);
                  return (
                  <div
                    key={m.key}
                    className="border border-slate-800 bg-slate-900/70 px-2.5 py-2 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-medium text-slate-100 text-[calc(0.6875rem*var(--cb-text-scale))] leading-snug flex flex-wrap items-center gap-1.5">
                        <span>{m.task}</span>
                        <span
                          title={prov.tooltip}
                          className={`px-1.5 py-0 rounded text-[calc(0.5625rem*var(--cb-text-scale))] font-medium shrink-0 ${prov.toneClass}`}
                        >
                          {prov.labelZh}
                        </span>
                      </div>
                      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400 font-mono">
                        {m.name}{m.key === 'reaction_t5' ? <CbDotText text="高级路径见下方" className="ml-1" /> : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {m.installed ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] cb-pill-success">
                          <span className="cb-text-success font-bold">✓</span>
                          {isDesktop ? '已安装' : '已启用'}
                        </span>
                      ) : !isDesktop && !m.webSupported ? (
                        <span
                          className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] border border-slate-700 bg-slate-900 text-slate-400"
                          title="该 192 MB 大模型仅在桌面端本地运行"
                        >
                          仅桌面端
                        </span>
                      ) : (
                        <>
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] cb-pill-danger"
                            title="未安装"
                          >
                            <span className="font-bold">✗</span>
                            未安装
                          </span>
                          <button
                            type="button"
                            disabled={Boolean(downloadingSuiteKey || downloadingSuiteTier || (m.key === 'reaction_t5' && isDownloadingInt8))}
                            onClick={() => handleDownloadOne(m.key, m.name, m.downloadUrl)}
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] cb-bg-accent-soft hover:cb-bg-accent-soft-hover border cb-border-accent-soft cb-text-accent disabled:opacity-50"
                            title={isDesktop ? '一键下载至本地模型目录' : '下载独立 ONNX 权重'}
                          >
                            <Download className="w-2.5 h-2.5" />
                            {downloadingSuiteKey === m.key || (m.key === 'reaction_t5' && isDownloadingInt8)
                              ? '下载中'
                              : '下载'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
              <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                {isDesktop ? (
                  <>
                    所有模型外置于 <code className="text-slate-400">sidecar/models/</code>，下载不增大主程序体积。
                  </>
                ) : (
                  'Web 端默认静默启用全部 31 个轻量化 ONNX 模型（Cloudflare Edge 加速分发 + 浏览器 Cache Storage 后台自动缓存）。'
                )}
              </p>
            </div>
            );
          })()}

          {/* 内置化学内核 */}
          <div className="bg-slate-950 border border-slate-800 p-3 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">内置 Rust 化学内核</span>
              <span className="cb-pill-success px-2 py-0.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                ✓ 已内置
              </span>
            </div>
            <p className="text-slate-400">
              弯箭头推演、投料收率计算、电荷分析、Hückel 芳香性判定、Mol/SDF 解析与 Smart-PNG 导出。
            </p>
          </div>

          {/* 核心离线库 + NASA9 */}
          <div className="bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-100">核心离线物质库与 NASA9 热力学</span>
              <span
                className={`px-2 py-0.5 text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  kbSqliteStats?.exists && (kbSqliteStats.totalCount ?? 0) >= 50000
                    ? 'cb-pill-success'
                    : 'cb-pill-danger'
                }`}
              >
                {kbSqliteStats?.exists && (kbSqliteStats.totalCount ?? 0) >= 50000
                  ? <CbDotText text={`${kbSqliteStats.dbKind === 'cloud_d1_tier1' ? '✓ 云端已启用' : '✓ 已安装'} · ${kbSqliteStats.totalCount.toLocaleString()} 条`} />
                  : '✗ 未安装'}
              </span>
            </div>
            <p className="text-slate-400">
              {kbSqliteStats?.exists && (kbSqliteStats.totalCount ?? 0) >= 50000
                ? kbSqliteStats.dbKind === 'cloud_d1_tier1'
                  ? `已直连 Cloudflare D1 + FTS5 全量云端物质库（共 ${kbSqliteStats.totalCount.toLocaleString()} 条物质，免下载毫秒级检索）。`
                  : `已挂载本地 SQLite 核心库（共 ${kbSqliteStats.totalCount.toLocaleString()} 条物质，${(kbSqliteStats.sizeBytes / 1024 / 1024).toFixed(0)} MB，含 NASA9 高温热力学与理化表）。`
                : '安装后解锁 56.7 万条中英结构检索与 NASA9 无机热力学平衡，桌面端与移动端均支持一键下载解压。'}
            </p>
            {isDesktop && !(kbSqliteStats?.exists && (kbSqliteStats.totalCount ?? 0) >= 50000) && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDownloadingKb}
                  onClick={() => {
                    setNotice(null);
                    setIsDownloadingKb(true);
                    void installTier1Kb(undefined, hfMirror.trim() || undefined)
                      .then(() => Promise.all([refreshCapabilities(), refreshReactionModelStatus(), refreshGraphEditModelStatus()]))
                      .then(() => flash('56.7 万核心离线库已安装就绪，已升级至 Standard 档'))
                      .catch((err: unknown) =>
                        flashError(err instanceof Error ? err.message : String(err))
                      )
                      .finally(() => setIsDownloadingKb(false));
                  }}
                  className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1 disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  {isDownloadingKb ? '正在下载并解压核心库…' : <CbDotText text="一键下载 56.7 万核心离线库 · 119 MB" />}
                </button>
              </div>
            )}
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
                        .then(() => Promise.all([refreshCapabilities(), refreshReactionModelStatus(), refreshGraphEditModelStatus()]))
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
                ReactionT5v2-forward 离线反应预测（Rust 原生 ONNX）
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
                  {reactionReady ? '已就绪' : '待下载模型'}
                </span>
              </div>
            </div>
            <p className="text-slate-400">
              {reactionModelStatus?.message ?? '正在检测 Rust 原生 ONNX 模型状态…'}
            </p>
            <input
              type="text"
              value={reactionModelDir}
              onChange={(e) => setReactionModelDir(e.target.value)}
              placeholder="可选：自定义 ReactionT5v2 ONNX 模型目录（留空自动探测 sidecar 与 data/models）"
              className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
            />

            {isDesktop && !reactionReady && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isDownloadingInt8}
                    onClick={() => {
                      setNotice(null);
                      flash('已提交 ReactionT5v2 INT8 后台下载，关闭此窗口仍会继续');
                      void downloadOnnxModelInBackground('reaction_t5', 'ReactionT5v2 INT8', hfMirror.trim() || undefined)
                        .then(() => getOnnxSuiteStatus().then(setOnnxSuite).catch(() => {}))
                        .catch((err: unknown) =>
                          flashError(err instanceof Error ? err.message : String(err))
                        );
                    }}
                    className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    {isDownloadingInt8
                      ? '正在下载安装 ReactionT5 INT8…'
                      : '一键下载 ReactionT5 INT8 模型 · 152 MB'}
                  </button>
                  <span className="cb-pill-success px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                    纯 Rust 原生 ONNX · 零 Python 依赖
                  </span>
                </div>
                <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                  内置 Rust ONNX Runtime 与分词器，彻底摆脱 Python 与 PyTorch 环境；
                  下载 152 MB INT8 模型包后即可全程断网毫秒级推理。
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
              </div>
            )}
          </div>

          {/* 轻量化图编辑扩展（GraphEdit-BE：内置 BE 核 + 可选 ONNX 扩展） */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-100">GraphEdit-BE ONNX</span>
              <div className="flex items-center gap-1.5">
                <span className="cb-pill-success px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))]">
                  BE 核已内置
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                    graphEditModelStatus?.onnxReady ? 'cb-pill-success' : 'cb-btn-secondary'
                  }`}
                >
                  {graphEditModelStatus?.onnxReady ? 'ONNX 已就绪' : '按需扩展'}
                </span>
              </div>
            </div>
            <p className="text-slate-400">
              {graphEditModelStatus?.message ??
                '内置 BE 矩阵图编辑核已就绪；下载 ~1 MB GraphEdit-BE ONNX 可与 ReactionT5v2 组成双模型交叉比对。'}
            </p>
            {isDesktop && (
              <div className="space-y-2 pt-1">
                {graphEditModelStatus?.onnxReady ? (
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 font-mono break-all">
                    已检测到本地权重：{graphEditModelStatus.modelPath ?? graphEditModelStatus.modelDir}
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isDownloadingGe}
                        onClick={() => {
                          setNotice(null);
                          setIsDownloadingGe(true);
                          void downloadGraphEditModel({
                            mirrorPrefix: hfMirror.trim() || undefined,
                          })
                            .then(() =>
                              Promise.all([
                                refreshCapabilities(),
                                refreshReactionModelStatus(),
                                refreshGraphEditModelStatus(),
                              ])
                            )
                            .then(() => {
                              flash('GraphEdit-BE ONNX 已下载就绪');
                            })
                            .catch((err: unknown) =>
                              flashError(err instanceof Error ? err.message : String(err))
                            )
                            .finally(() => setIsDownloadingGe(false));
                        }}
                        className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {isDownloadingGe ? '正在下载 GraphEdit-BE…' : '一键下载 GraphEdit-BE ONNX'}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={geLocalPath}
                        onChange={(e) => setGeLocalPath(e.target.value)}
                        placeholder="或输入本地 graphedit_be.onnx 文件路径"
                        className="flex-1 min-w-[180px] px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                      />
                      <button
                        type="button"
                        disabled={isDownloadingGe || !geLocalPath.trim()}
                        onClick={() => {
                          setNotice(null);
                          setIsDownloadingGe(true);
                          void downloadGraphEditModel({
                            mirrorPrefix: hfMirror.trim() || undefined,
                            localPath: geLocalPath.trim(),
                          })
                            .then(() =>
                              Promise.all([
                                refreshCapabilities(),
                                refreshReactionModelStatus(),
                                refreshGraphEditModelStatus(),
                              ])
                            )
                            .then(() => {
                              setGeLocalPath('');
                              flash('GraphEdit-BE ONNX 本地权重已导入');
                            })
                            .catch((err: unknown) =>
                              flashError(err instanceof Error ? err.message : String(err))
                            )
                            .finally(() => setIsDownloadingGe(false));
                        }}
                        className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                      >
                        导入本地文件
                      </button>
                    </div>
                    {isDownloadingGe && (
                      <DownloadProgressBar progress={downloadProgress['graphedit-onnx']} />
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* OpenBabel 格式转换 */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">OpenBabel 格式转换</span>
              <span
                className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  capabilities?.obabel.available ? 'cb-pill-success' : 'cb-btn-secondary'
                }`}
              >
                {capabilities?.obabel.available ? '已就绪' : '按需扩展'}
              </span>
            </div>
            <p className="text-slate-400">{capabilities?.obabel.message}</p>
            {isDesktop && !capabilities?.obabel.available && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={obabelMirror}
                    onChange={(e) => setObabelMirror(e.target.value)}
                    placeholder="可选 GitHub 加速前缀（如 https://ghfast.top，留空直连）"
                    className="flex-1 min-w-[180px] px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  />
                  <button
                    type="button"
                    disabled={isInstallingObabel}
                    onClick={() => {
                      setNotice(null);
                      setIsInstallingObabel(true);
                      void installObabelEngine({
                        mirrorPrefix:
                          obabelMirror.trim() || xtbMirror.trim() || hfMirror.trim() || undefined,
                      })
                        .then(() => refreshCapabilities())
                        .then(() => flash('OpenBabel 已安装并就绪'))
                        .catch((err: unknown) =>
                          flashError(err instanceof Error ? err.message : String(err))
                        )
                        .finally(() => setIsInstallingObabel(false));
                    }}
                    className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {isInstallingObabel ? '正在安装 OpenBabel…' : '一键安装 OpenBabel'}
                  </button>
                </div>
                {isInstallingObabel && (
                  <DownloadProgressBar progress={downloadProgress['obabel']} />
                )}
              </div>
            )}
            <input
              type="text"
              value={obabelCustomPath}
              onChange={(e) => setObabelCustomPath(e.target.value)}
              placeholder="可选：手动指定 obabel.exe 路径以支持 .cdx / .cif / .mol2"
              className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void Promise.all([
                  refreshCapabilities(),
                  refreshReactionModelStatus(),
                  refreshGraphEditModelStatus(),
                ]).then(() =>
                  flash('已完成本地计算引擎与离线模型重新探测')
                );
              }}
              className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重新探测本地计算引擎
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setShowThemeModal(true);
              }}
              className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md"
            >
              <Settings className="w-3.5 h-3.5" />
              更多设置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
