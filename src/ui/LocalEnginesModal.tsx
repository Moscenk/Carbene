import React, { useEffect, useState } from 'react';
import { Check, Cpu, Download, RefreshCw, TriangleAlert, X } from 'lucide-react';
import {
  downloadOnnxSuiteModel,
  downloadOnnxSuiteTier,
  getOnnxSuiteStatus,
  installTier1Kb,
  isReactionModelReady,
  isTauriRuntime,
  type OnnxSuiteStatus,
} from '../kernel/kernelBridge';
import { computeRuntimeEdition, isMobileRuntime } from '../kernel/runtimeEdition';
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
  const downloadInt8Model = useWorkspaceStore((s) => s.downloadInt8Model);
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

  const portableInfo = useWorkspaceStore((s) => s.portableInfo);
  const activatePortableMode = useWorkspaceStore((s) => s.activatePortableMode);
  const exportAppConfig = useWorkspaceStore((s) => s.exportAppConfig);
  const importAppConfig = useWorkspaceStore((s) => s.importAppConfig);

  const isDesktop = isTauriRuntime();
  const isMobile = isMobileRuntime(runtimePlatform);
  const [isDownloadingKb, setIsDownloadingKb] = useState(false);
  const [isDownloadingInt8, setIsDownloadingInt8] = useState(false);
  const [isDownloadingGe, setIsDownloadingGe] = useState(false);
  const [isInstallingObabel, setIsInstallingObabel] = useState(false);
  const [geLocalPath, setGeLocalPath] = useState('');
  const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);
  const [xtbMirror, setXtbMirror] = useState('');
  const [hfMirror, setHfMirror] = useState('');
  const [onnxSuite, setOnnxSuite] = useState<OnnxSuiteStatus | null>(null);
  const [suiteTierTab, setSuiteTierTab] = useState<'all' | 'lite' | 'standard' | 'extended'>('all');
  const [suiteCatFilter, setSuiteCatFilter] = useState<string>('全部');
  const [downloadingSuiteKey, setDownloadingSuiteKey] = useState<string | null>(null);
  const [downloadingSuiteTier, setDownloadingSuiteTier] = useState<string | null>(null);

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
                    className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono ${
                      pack.installed ? 'cb-pill-success' : 'cb-btn-secondary opacity-75'
                    }`}
                  >
                    {pack.installed ? '✓' : '○'} {pack.label} · {pack.detail}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-slate-400 text-[calc(0.6875rem*var(--cb-text-scale))]">
                Web Demo 使用浏览器纯前端 WASM 内核、10k 精选扩展库与 L1 键能估算；完整 56.7 万离线核心库、NASA9 无机 GEM、GFN2-xTB 与本地 ONNX 模型请在桌面版中按需安装。
              </p>
            )}
          </div>

          {/* 多档本地 ONNX 模型套件矩阵（Lite 16 / Standard 24 / Extended 32 · Web 同步 Lite · 支持一键分档/单模型下载） */}
          {onnxSuite && (() => {
            const allModels = onnxSuite.models;
            const liteCount = allModels.filter((m) => m.tier === 'lite').length;
            const stdCount = allModels.filter((m) => m.tier === 'standard').length;
            const extCount = allModels.filter((m) => m.tier === 'extended').length;
            const liteMissing = allModels.filter((m) => m.tier === 'lite' && !m.installed).length;
            const stdMissing = allModels.filter((m) => (m.tier === 'lite' || m.tier === 'standard') && !m.installed).length;
            const extGnnMissing = allModels.filter((m) => m.key !== 'reaction_t5' && !m.installed).length;
            const categories = ['全部', ...Array.from(new Set(allModels.map((m) => m.category || '其他')))];
            const filteredModels = allModels.filter((m) => {
              const tierOk = suiteTierTab === 'all' || m.tier === suiteTierTab;
              const catOk = suiteCatFilter === '全部' || (m.category || '其他') === suiteCatFilter;
              return tierOk && catOk;
            });

            const handleDownloadOne = (modelKey: string, modelName: string, downloadUrl?: string) => {
              if (modelKey === 'reaction_t5') {
                setNotice(null);
                setIsDownloadingInt8(true);
                void downloadInt8Model(hfMirror.trim() || undefined)
                  .then(() => getOnnxSuiteStatus().then(setOnnxSuite))
                  .then(() => flash('ReactionT5v2 INT8 已下载并就绪'))
                  .catch((err: unknown) => flashError(err instanceof Error ? err.message : String(err)))
                  .finally(() => setIsDownloadingInt8(false));
                return;
              }
              if (!isDesktop) {
                if (downloadUrl) window.open(downloadUrl, '_blank', 'noopener,noreferrer');
                return;
              }
              setNotice(null);
              setDownloadingSuiteKey(modelKey);
              void downloadOnnxSuiteModel(modelKey)
                .then((st) => {
                  setOnnxSuite(st);
                  void refreshGraphEditModelStatus();
                  flash(`${modelName} 已下载并安装到 sidecar/models 目录`);
                })
                .catch((err: unknown) => flashError(err instanceof Error ? err.message : String(err)))
                .finally(() => setDownloadingSuiteKey(null));
            };

            const handleDownloadTier = (tier: 'lite' | 'standard' | 'extended', label: string) => {
              if (!isDesktop) {
                flashError('批量一键下载仅支持桌面版，Web 端自动按需缓存 Lite 模型');
                return;
              }
              setNotice(null);
              setDownloadingSuiteTier(tier);
              void downloadOnnxSuiteTier(tier)
                .then((st) => {
                  setOnnxSuite(st);
                  void refreshGraphEditModelStatus();
                  flash(`${label} 缺失模型已全部一键下载完成（${st.installedCount}/${st.totalCount} 已就绪）`);
                })
                .catch((err: unknown) => flashError(err instanceof Error ? err.message : String(err)))
                .finally(() => setDownloadingSuiteTier(null));
            };

            return (
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">
                  本地 ONNX 化学模型矩阵（Lite 16 · Standard 24 · Extended 32）
                </span>
                <span className="cb-pill-accent px-2 py-0.5 rounded font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
                  {onnxSuite.installedCount}/{onnxSuite.totalCount} 已就绪
                </span>
              </div>

              {/* 一键分档下载工具栏 */}
              {isDesktop && (liteMissing > 0 || stdMissing > 0 || extGnnMissing > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                  {liteMissing > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(downloadingSuiteTier || downloadingSuiteKey)}
                      onClick={() => handleDownloadTier('lite', 'Lite 16 模型')}
                      className="cb-btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.625rem*var(--cb-text-scale))] disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      {downloadingSuiteTier === 'lite' ? '正在下载 Lite…' : `一键补齐 Lite 缺失 (${liteMissing})`}
                    </button>
                  )}
                  {stdMissing > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(downloadingSuiteTier || downloadingSuiteKey)}
                      onClick={() => handleDownloadTier('standard', 'Standard 24 模型')}
                      className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.625rem*var(--cb-text-scale))] disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      {downloadingSuiteTier === 'standard' ? '正在下载 Standard…' : `一键补齐 Standard (${stdMissing})`}
                    </button>
                  )}
                  {extGnnMissing > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(downloadingSuiteTier || downloadingSuiteKey)}
                      onClick={() => handleDownloadTier('extended', 'Extended 全部 31 GNN')}
                      className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.625rem*var(--cb-text-scale))] disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      {downloadingSuiteTier === 'extended' ? '正在下载全部 GNN…' : `一键补齐全部 GNN (${extGnnMissing})`}
                    </button>
                  )}
                </div>
              )}

              {/* 分档切换 + 领域筛选 */}
              <div className="flex flex-wrap items-center gap-1">
                {([
                  ['all', `全部 (${allModels.length})`],
                  ['lite', `Lite / Web (${liteCount})`],
                  ['standard', `Standard (+${stdCount})`],
                  ['extended', `Extended (+${extCount})`],
                ] as const).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSuiteTierTab(key)}
                    className={`px-2 py-0.5 rounded font-mono text-[calc(0.625rem*var(--cb-text-scale))] border ${
                      suiteTierTab === key
                        ? 'cb-pill-accent border-sky-500/50 font-semibold'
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
                    className={`px-1.5 py-0.5 rounded text-[calc(0.5625rem*var(--cb-text-scale))] border ${
                      suiteCatFilter === cat
                        ? 'bg-slate-800 border-slate-600 text-slate-100 font-medium'
                        : 'bg-slate-950 border-slate-800/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* 紧凑可滚动模型列表 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-72 overflow-y-auto pr-1">
                {filteredModels.map((m) => (
                  <div
                    key={m.key}
                    className="rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 flex flex-col gap-0.5"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-medium text-slate-100 text-[calc(0.6875rem*var(--cb-text-scale))] truncate">
                        {m.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[calc(0.5625rem*var(--cb-text-scale))]">
                          {m.tier === 'lite'
                            ? 'Lite'
                            : m.tier === 'standard'
                              ? 'Std'
                              : 'Ext'}
                        </span>
                        {m.installed ? (
                          <span className="px-1.5 py-0.5 rounded text-[calc(0.5625rem*var(--cb-text-scale))] cb-pill-success">
                            已就绪{m.sizeBytes > 0 ? ` ${(m.sizeBytes / 1024 / 1024).toFixed(m.sizeBytes > 10_000_000 ? 0 : 2)}M` : ''}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(downloadingSuiteKey || downloadingSuiteTier || (m.key === 'reaction_t5' && isDownloadingInt8))}
                            onClick={() => handleDownloadOne(m.key, m.name, m.downloadUrl)}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[calc(0.5625rem*var(--cb-text-scale))] bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 disabled:opacity-50"
                            title={isDesktop ? '一键下载至本地 sidecar/models 目录' : '下载独立 ONNX 权重'}
                          >
                            <Download className="w-2.5 h-2.5" />
                            {downloadingSuiteKey === m.key || (m.key === 'reaction_t5' && isDownloadingInt8)
                              ? '下载中'
                              : '下载'}
                          </button>
                        )}
                      </div>
                    </div>
                    <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 leading-snug">
                      {m.task}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                所有下载的模型均保存于外部 <code className="text-slate-400">sidecar/models/</code> 目录，不改变主程序本体体积。
              </p>
            </div>
            );
          })()}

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

          {/* 52w 核心离线库 + NASA9（Standard 档核心扩展包） */}
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-100">52w 核心离线物质库 + NASA9 热力学（Standard 档）</span>
              <span
                className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  kbSqliteStats?.exists && (kbSqliteStats.totalCount ?? 0) >= 50000
                    ? 'cb-pill-success'
                    : 'cb-pill-warn'
                }`}
              >
                {kbSqliteStats?.exists && (kbSqliteStats.totalCount ?? 0) >= 50000
                  ? `已就绪 (${kbSqliteStats.totalCount.toLocaleString()} 条)`
                  : '待安装'}
              </span>
            </div>
            <p className="text-slate-400">
              {kbSqliteStats?.exists && (kbSqliteStats.totalCount ?? 0) >= 50000
                ? `已挂载本地 SQLite 核心库（共 ${kbSqliteStats.totalCount.toLocaleString()} 条物质，${(kbSqliteStats.sizeBytes / 1024 / 1024).toFixed(0)} MB，含 NASA9 高温热力学与理化表）。`
                : '安装后解锁 52 万条中英结构检索与 NASA9 无机吉布斯自由能最小化（GEM），桌面端与移动端均支持一键下载解压。'}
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
                      .then(() => flash('52w 核心离线库已下载并安装就绪，已升级至 Standard 档'))
                      .catch((err: unknown) =>
                        flashError(err instanceof Error ? err.message : String(err))
                      )
                      .finally(() => setIsDownloadingKb(false));
                  }}
                  className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  {isDownloadingKb ? '正在下载并解压 52w 核心库…' : '一键下载安装 52w 核心离线库 (~220 MB)'}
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
                      setIsDownloadingInt8(true);
                      void downloadInt8Model(hfMirror.trim() || undefined)
                        .then(() => Promise.all([refreshCapabilities(), refreshReactionModelStatus(), refreshGraphEditModelStatus()]))
                        .then(() => flash('ReactionT5 INT8 模型已就绪，Rust 原生 ONNX 零 Python 离线推理已激活'))
                        .catch((err: unknown) =>
                          flashError(err instanceof Error ? err.message : String(err))
                        )
                        .finally(() => setIsDownloadingInt8(false));
                    }}
                    className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    {isDownloadingInt8
                      ? '正在下载安装 ReactionT5 INT8…'
                      : '一键下载 ReactionT5 INT8 模型（192 MB）'}
                  </button>
                  <span className="cb-pill-success px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))]">
                    纯 Rust 原生 ONNX · 零 Python 依赖
                  </span>
                </div>
                <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                  内置 Rust ONNX Runtime 与分词器，彻底摆脱 Python 与 PyTorch 环境；
                  下载 192 MB INT8 模型包后即可全程断网毫秒级推理。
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
                <button
                  type="button"
                  disabled={isInstallingObabel}
                  onClick={() => {
                    setNotice(null);
                    setIsInstallingObabel(true);
                    void installObabelEngine({
                      mirrorPrefix: hfMirror.trim() || undefined,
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

          {/* 移动硬盘便携模式与配置迁移（仅桌面端显示） */}
          {!isMobile && (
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
          )}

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
        </div>
      </div>
    </div>
  );
};
