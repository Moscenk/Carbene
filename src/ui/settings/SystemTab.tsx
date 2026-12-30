import React from 'react';
import { Cpu, Database, Download, FolderOpen, RefreshCw, RotateCcw, Star, Trash2, Upload } from 'lucide-react';
import { setAutostartEnabled } from '../../services/desktopSystem';
import { clearCrashAutosave, isTauriRuntime, openDataDirectory } from '../../kernel/kernelBridge';
import { RuntimeCapabilityCard } from './SettingsWidgets';

export interface SystemTabProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ctx: Record<string, any>;
}

export const SystemTab: React.FC<SystemTabProps> = ({ ctx }) => {
  const {
    activatePortableMode,
    applyingUpdate,
    autoCheckUpdate,
    autosaveIntervalSec,
    autosaveMaxCount,
    autostartEnabled,
    checkingUpdate,
    clearAllFavorites,
    closeBehavior,
    configNotice,
    confirmClearFavs,
    favImportInputRef,
    favoriteCount,
    handleApplyUpdate,
    handleCheckUpdate,
    handleExportConfig,
    handleExportFavorites,
    handleImportConfigFile,
    handleImportFavoritesFile,
    importInputRef,
    isEn,
    isMobile,
    minimizeToTray,
    portableInfo,
    resetAllSettings,
    setAutoCheckUpdate,
    setAutosaveIntervalSec,
    setAutosaveMaxCount,
    setAutostartState,
    setCloseBehavior,
    setConfigNotice,
    setConfirmClearFavs,
    setMinimizeToTray,
    setUpdateNotice,
    updateInfo,
    updateNotice,
    updateProgress,
  } = ctx;
  return (
    <>
          {/* 运行能力与模型状态 */}
          <section className="space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
              {isEn ? 'Runtime & Model Status' : '运行能力与模型状态'}
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
              <RuntimeCapabilityCard isEn={isEn} />
            </div>
          </section>

          {/* 便携模式 */}
          {!isMobile && (
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5"><FolderOpen className="w-3.5 h-3.5 shrink-0 cb-text-accent" />便携模式</span>
              <span
                className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  portableInfo?.isPortable ? 'cb-pill-success' : 'cb-btn-secondary'
                }`}
              >
                {portableInfo?.isPortable ? '便携模式' : '标准模式'}
              </span>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              {portableInfo && (
                <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-400 break-all">
                  数据目录：{portableInfo.dataDir}
                </div>
              )}
              {!portableInfo?.isPortable && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void activatePortableMode().then(() =>
                        setConfigNotice('已生成 portable.flag 与同级 data/ 目录，重启后生效')
                      )
                    }
                    className="cb-block-active px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-medium"
                  >
                    切换为便携模式
                  </button>
                </div>
              )}
            </div>
          </section>
          )}
          {/* 启动、关闭与自动保存 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
              {isEn ? 'Startup, Close & Autosave' : '启动、关闭与自动保存'}
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Close behavior' : '关闭行为'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['ask', isEn ? 'Ask' : '逐个询问'], ['autosave_exit', isEn ? 'Autosave & exit' : '自动保存后退出']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setCloseBehavior(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        closeBehavior === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Launch at system startup' : '开机自动启动'}</span>
                {isTauriRuntime() ? (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !autostartEnabled;
                      void setAutostartEnabled(next)
                        .then((res) => {
                          setAutostartState(res);
                          setUpdateNotice(res ? (isEn ? 'Autostart enabled' : '已开启开机自启') : (isEn ? 'Autostart disabled' : '已关闭开机自启'));
                        })
                        .catch((err) => setUpdateNotice(err instanceof Error ? err.message : String(err)));
                    }}
                    className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors ${
                      autostartEnabled ? 'cb-block-active' : 'cb-btn-secondary'
                    }`}
                  >
                    {autostartEnabled ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                  </button>
                ) : (
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">{isEn ? 'Desktop only' : '仅桌面端支持'}</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Minimize to system tray on close' : '关闭窗口时最小化到系统托盘'}</span>
                {isTauriRuntime() ? (
                  <button
                    type="button"
                    onClick={() => setMinimizeToTray(!minimizeToTray)}
                    className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors ${
                      minimizeToTray ? 'cb-block-active' : 'cb-btn-secondary'
                    }`}
                  >
                    {minimizeToTray ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                  </button>
                ) : (
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">{isEn ? 'Desktop only' : '仅桌面端支持'}</span>
                )}
              </div>
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">{isEn ? 'Autosave interval' : '自动保存间隔'}</span>
                  <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                    {autosaveIntervalSec <= 0
                      ? (isEn ? 'Off' : '关闭')
                      : autosaveIntervalSec >= 60
                        ? `${Math.round(autosaveIntervalSec / 60)} ${isEn ? 'min' : '分钟'}`
                        : `${autosaveIntervalSec} ${isEn ? 's' : '秒'}`}
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {(
                    [
                      [0, isEn ? 'Off' : '关闭'],
                      [15, isEn ? '15s' : '15 秒'],
                      [30, isEn ? '30s' : '30 秒'],
                      [60, isEn ? '1m' : '1 分钟'],
                      [180, isEn ? '3m' : '3 分钟'],
                      [300, isEn ? '5m' : '5 分钟'],
                    ] as const
                  ).map(([sec, lbl]) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setAutosaveIntervalSec(sec)}
                      className={`px-1.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-center transition-colors ${
                        autosaveIntervalSec === sec
                          ? 'cb-block-active font-semibold'
                          : 'cb-btn-secondary'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">{isEn ? 'Autosave retention count' : '自动保存保留数量'}</span>
                  <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                    {autosaveMaxCount}{isEn ? '' : ' 份'}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {([1, 3, 5, 10, 20] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      disabled={autosaveIntervalSec <= 0}
                      onClick={() => setAutosaveMaxCount(cnt)}
                      className={`px-1.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-center transition-colors disabled:opacity-40 ${
                        autosaveMaxCount === cnt
                          ? 'cb-block-active font-semibold'
                          : 'cb-btn-secondary'
                      }`}
                    >
                      {cnt}{isEn ? '' : ' 份'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          {/* 配置导入 / 导出 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 cb-text-accent" />
                配置导入 / 导出
              </div>
              <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                收藏 {favoriteCount} 项
              </span>
            </div>
            <div className="bg-slate-950/60 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleExportConfig()}
                  className="cb-block-active inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出设置
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <Upload className="w-3.5 h-3.5" />
                  导入设置
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportFavorites()}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <Star className="w-3.5 h-3.5" />
                  导出收藏夹
                </button>
                <button
                  type="button"
                  onClick={() => favImportInputRef.current?.click()}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <Upload className="w-3.5 h-3.5" />
                  导入收藏夹
                </button>
                <button
                  type="button"
                  disabled={favoriteCount === 0}
                  onClick={() => {
                    if (!confirmClearFavs) {
                      setConfirmClearFavs(true);
                      return;
                    }
                    clearAllFavorites();
                    setConfirmClearFavs(false);
                    setConfigNotice('已清空全部收藏记录（含本地 data/favorites.json 备份）。');
                  }}
                  onBlur={() => setConfirmClearFavs(false)}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 hover:cb-text-danger"
                >
                  {confirmClearFavs ? `确定清空 ${favoriteCount} 项？` : '清空全部收藏'}
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => void handleImportConfigFile(e)}
                />
                <input
                  ref={favImportInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => void handleImportFavoritesFile(e)}
                />
              </div>
              {configNotice && (
                <div className="text-[11px] cb-text-accent w-full pt-1">{configNotice}</div>
              )}
            </div>
          </section>
          {/* 数据与重置 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5"><Database className="w-3.5 h-3.5 shrink-0 cb-text-accent" />数据与重置</div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 flex flex-wrap items-center gap-2">
              {isTauriRuntime() && (
                <>
                  <button
                    type="button"
                    onClick={() => void openDataDirectory().catch(() => {})}
                    className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    <FolderOpen className="w-3 h-3" />
                    打开 data/
                  </button>
                  <button
                    type="button"
                    onClick={() => void openDataDirectory('autosave').catch(() => {})}
                    className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    <FolderOpen className="w-3 h-3" />
                    打开 autosave/
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  void clearCrashAutosave().then(() => setConfigNotice('已清理自动保存快照'))
                }
                className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
              >
                <Trash2 className="w-3 h-3" />
                清理快照
              </button>
              <button
                type="button"
                onClick={() => {
                  resetAllSettings();
                  setConfigNotice('已恢复默认设置');
                }}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
              >
                <RotateCcw className="w-3 h-3" />
                恢复默认设置
              </button>
            </div>
          </section>
          {/* 版本与更新 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 cb-text-accent" />
                {isEn ? 'Version & Updates' : '版本与更新'}
              </div>
              <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                v{updateInfo?.currentVersion ?? (typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.1')}
                {updateInfo?.currentSha ? ` · ${updateInfo.currentSha.slice(0, 7)}` : ''}
              </span>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Auto-check updates on startup (version & build SHA)' : '启动时自动检查更新（含同版本新构建）'}</span>
                <button
                  type="button"
                  onClick={() => setAutoCheckUpdate(!autoCheckUpdate)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors ${
                    autoCheckUpdate ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {autoCheckUpdate ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={checkingUpdate || applyingUpdate}
                    onClick={() => void handleCheckUpdate()}
                    className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
                    {checkingUpdate ? (isEn ? 'Checking…' : '检查中…') : (isEn ? 'Check Updates' : '检查更新')}
                  </button>
                  {updateInfo?.hasUpdate && (
                    <button
                      type="button"
                      disabled={applyingUpdate}
                      onClick={() => void handleApplyUpdate()}
                      className="cb-block-active inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      {applyingUpdate
                        ? (isEn ? `Downloading ${updateProgress?.percent ?? 0}%…` : `下载中 ${updateProgress?.percent ?? 0}%…`)
                        : updateInfo.updateReason === 'newer_build'
                          ? (isEn ? `Update build (${updateInfo.latestSha?.slice(0, 7) ?? 'latest'})` : `更新至最新构建 (${updateInfo.latestSha?.slice(0, 7) ?? 'latest'})`)
                          : (isEn ? `Update to v${updateInfo.latestVersion}` : `一键更新至 v${updateInfo.latestVersion}`)}
                    </button>
                  )}
                </div>
              </div>
              {applyingUpdate && updateProgress && (
                <div className="w-full h-1.5 rounded bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(2, updateProgress.percent))}%` }}
                  />
                </div>
              )}
              {updateNotice && (
                <div className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-200">
                  {updateNotice}
                </div>
              )}
              {updateInfo?.hasUpdate && updateInfo.releaseNotes && (
                <div className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 max-h-24 overflow-y-auto whitespace-pre-wrap">
                  {updateInfo.releaseNotes}
                </div>
              )}
            </div>
          </section>
    </>
  );
};
