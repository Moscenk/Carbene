import React, { useEffect, useRef, useState } from 'react';
import { Check, Database, Download, FolderOpen, Globe, Languages, LayoutGrid, Maximize, Monitor, Palette, Plus, RefreshCw, RotateCcw, Settings, SlidersHorizontal, Star, Trash2, Type, Upload, X, Zap } from 'lucide-react';
import { SUPERATOM_CATALOG } from '../editor2d/superatomDisplay';
import { CUSTOM_FIELD_GROUPS, HalfLifeThresholdSetting, RuntimeCapabilityCard, SETTINGS_SEARCH_INDEX, type SettingsTabId } from './settings/SettingsWidgets';
import {
  AROMATICITY_STYLE_META,
  AROMATICITY_STYLE_ORDER,
} from '../editor2d/aromaticityStyle';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { formatBytesCompact } from '../kernel/computeEngineScheduler';
import { isMobileRuntime } from '../kernel/runtimeEdition';
import {
  getAutostartEnabled,
  listenUpdateProgress,
  setAutostartEnabled,
  type UpdateProgressPayload,
} from '../services/desktopSystem';
import {
  checkAppUpdate,
  clearCrashAutosave,
  downloadAndApplyUpdate,
  forceCloseMainWindow,
  getNetworkProxy,
  isTauriRuntime,
  openDataDirectory,
  saveTextFile,
  setNetworkProxy,
  type AppUpdateInfo,
  type NetworkProxyStatus,
} from '../kernel/kernelBridge';
import {
  DEFAULT_THEME_ID,
  TEXT_SCALE_PRESETS,
  THEME_PRESETS,
  UI_SCALE_PRESETS,
  exportThemeJson,
  parseImportedThemeJson,
  resolveSemanticArrowsAndStates,
  resolveSemanticNodeBorders,
  resolveTheme,
} from '../theme/themes';



export const ThemeModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showThemeModal);
  const setOpen = useWorkspaceStore((s) => s.setShowThemeModal);
  const themeId = useWorkspaceStore((s) => s.themeId);
  const styleTone = useWorkspaceStore((s) => s.styleTone);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const setThemePreset = useWorkspaceStore((s) => s.setThemePreset);
  const setStyleTone = useWorkspaceStore((s) => s.setStyleTone);
  const updateCustomColor = useWorkspaceStore((s) => s.updateCustomColor);
  const applyImportedCustomTheme = useWorkspaceStore((s) => s.applyImportedCustomTheme);
  const importThemeInputRef = useRef<HTMLInputElement>(null);
  const [themeNotice, setThemeNotice] = useState<string>('');
  const uiScale = useWorkspaceStore((s) => s.uiScale);
  const textScale = useWorkspaceStore((s) => s.textScale);
  const setUiScale = useWorkspaceStore((s) => s.setUiScale);
  const setTextScale = useWorkspaceStore((s) => s.setTextScale);
  const resetScale = useWorkspaceStore((s) => s.resetScale);
  const viewportLayoutMode = useWorkspaceStore((s) => s.viewportLayoutMode);
  const setViewportLayoutMode = useWorkspaceStore((s) => s.setViewportLayoutMode);
  const cardFormulaMode = useWorkspaceStore((s) => s.cardFormulaMode);
  const setCardFormulaMode = useWorkspaceStore((s) => s.setCardFormulaMode);
  const cardShowHillFormula = useWorkspaceStore((s) => s.cardShowHillFormula);
  const setCardShowHillFormula = useWorkspaceStore((s) => s.setCardShowHillFormula);
  const cardShowMw = useWorkspaceStore((s) => s.cardShowMw);
  const setCardShowMw = useWorkspaceStore((s) => s.setCardShowMw);
  const enabledSuperatoms = useWorkspaceStore((s) => s.enabledSuperatoms);
  const setEnabledSuperatoms = useWorkspaceStore((s) => s.setEnabledSuperatoms);
  const toggleSuperatomAbbr = useWorkspaceStore((s) => s.toggleSuperatomAbbr);
  const resetEnabledSuperatoms = useWorkspaceStore((s) => s.resetEnabledSuperatoms);
  const bondStrokeWidth = useWorkspaceStore((s) => s.bondStrokeWidth);
  const setBondStrokeWidth = useWorkspaceStore((s) => s.setBondStrokeWidth);
  const aromaticityDisplayStyle = useWorkspaceStore((s) => s.aromaticityDisplayStyle);
  const setAromaticityDisplayStyle = useWorkspaceStore((s) => s.setAromaticityDisplayStyle);
  const nameDisplayLocale = useWorkspaceStore((s) => s.nameDisplayLocale);
  const setNameDisplayLocale = useWorkspaceStore((s) => s.setNameDisplayLocale);
  const statusLightDurationSec = useWorkspaceStore((s) => s.statusLightDurationSec);
  const setStatusLightDurationSec = useWorkspaceStore((s) => s.setStatusLightDurationSec);
  const networkProxyMode = useWorkspaceStore((s) => s.networkProxyMode);
  const setNetworkProxyMode = useWorkspaceStore((s) => s.setNetworkProxyMode);
  const networkProxyUrl = useWorkspaceStore((s) => s.networkProxyUrl);
  const setNetworkProxyUrl = useWorkspaceStore((s) => s.setNetworkProxyUrl);
  const [proxyDraftUrl, setProxyDraftUrl] = useState(networkProxyUrl);
  const [proxyStatus, setProxyStatus] = useState<NetworkProxyStatus | null>(null);
  const modelMirrorMode = useWorkspaceStore((s) => s.modelMirrorMode);
  const setModelMirrorMode = useWorkspaceStore((s) => s.setModelMirrorMode);
  const modelMirrorUrls = useWorkspaceStore((s) => s.modelMirrorUrls);
  const setModelMirrorUrls = useWorkspaceStore((s) => s.setModelMirrorUrls);
  const resetModelMirrorUrls = useWorkspaceStore((s) => s.resetModelMirrorUrls);
  const autoCheckUpdate = useWorkspaceStore((s) => s.autoCheckUpdate);
  const setAutoCheckUpdate = useWorkspaceStore((s) => s.setAutoCheckUpdate);
  const minimizeToTray = useWorkspaceStore((s) => s.minimizeToTray);
  const setMinimizeToTray = useWorkspaceStore((s) => s.setMinimizeToTray);
  const [autostartEnabled, setAutostartState] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressPayload | null>(null);
  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getAutostartEnabled().then(setAutostartState);
    let unlisten: (() => void) | null = null;
    void listenUpdateProgress((p) => setUpdateProgress(p)).then((fn) => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, []);
  const rememberLastWidgets = useWorkspaceStore((s) => s.rememberLastWidgets);
  const setRememberLastWidgets = useWorkspaceStore((s) => s.setRememberLastWidgets);
  const startupLayoutPref = useWorkspaceStore((s) => s.startupLayoutPref);
  const setStartupLayoutPref = useWorkspaceStore((s) => s.setStartupLayoutPref);
  const autoComputeDeltaG = useWorkspaceStore((s) => s.autoComputeDeltaG);
  const setAutoComputeDeltaG = useWorkspaceStore((s) => s.setAutoComputeDeltaG);
  const isomerBatchSize = useWorkspaceStore((s) => s.isomerBatchSize);
  const setIsomerBatchSize = useWorkspaceStore((s) => s.setIsomerBatchSize);
  const showCanvasDotGrid = useWorkspaceStore((s) => s.showCanvasDotGrid);
  const setShowCanvasDotGrid = useWorkspaceStore((s) => s.setShowCanvasDotGrid);
  const polymerDegreeSymbol = useWorkspaceStore((s) => s.polymerDegreeSymbol);
  const setPolymerDegreeSymbol = useWorkspaceStore((s) => s.setPolymerDegreeSymbol);
  const polymerOligomerUnits = useWorkspaceStore((s) => s.polymerOligomerUnits);
  const setPolymerOligomerUnits = useWorkspaceStore((s) => s.setPolymerOligomerUnits);
  const defaultReactionTempC = useWorkspaceStore((s) => s.defaultReactionTempC);
  const setDefaultReactionTempC = useWorkspaceStore((s) => s.setDefaultReactionTempC);
  const defaultReactionSolvent = useWorkspaceStore((s) => s.defaultReactionSolvent);
  const setDefaultReactionSolvent = useWorkspaceStore((s) => s.setDefaultReactionSolvent);
  const resetWorkspaceLayout = useWorkspaceStore((s) => s.resetWorkspaceLayout);
  const rememberLastDisplay = useWorkspaceStore((s) => s.rememberLastDisplay);
  const setRememberLastDisplay = useWorkspaceStore((s) => s.setRememberLastDisplay);
  const autosaveIntervalSec = useWorkspaceStore((s) => s.autosaveIntervalSec);
  const setAutosaveIntervalSec = useWorkspaceStore((s) => s.setAutosaveIntervalSec);
  const autosaveMaxCount = useWorkspaceStore((s) => s.autosaveMaxCount);
  const setAutosaveMaxCount = useWorkspaceStore((s) => s.setAutosaveMaxCount);
  const unitTemp = useWorkspaceStore((s) => s.unitTemp);
  const setUnitTemp = useWorkspaceStore((s) => s.setUnitTemp);
  const unitPressure = useWorkspaceStore((s) => s.unitPressure);
  const setUnitPressure = useWorkspaceStore((s) => s.setUnitPressure);
  const unitAmount = useWorkspaceStore((s) => s.unitAmount);
  const setUnitAmount = useWorkspaceStore((s) => s.setUnitAmount);
  const unitMass = useWorkspaceStore((s) => s.unitMass);
  const setUnitMass = useWorkspaceStore((s) => s.setUnitMass);
  const unitEnergy = useWorkspaceStore((s) => s.unitEnergy);
  const setUnitEnergy = useWorkspaceStore((s) => s.setUnitEnergy);
  const closeBehavior = useWorkspaceStore((s) => s.closeBehavior);
  const setCloseBehavior = useWorkspaceStore((s) => s.setCloseBehavior);
  const undoLimit = useWorkspaceStore((s) => s.undoLimit);
  const setUndoLimit = useWorkspaceStore((s) => s.setUndoLimit);
  const autoLayoutSpacing = useWorkspaceStore((s) => s.autoLayoutSpacing);
  const setAutoLayoutSpacing = useWorkspaceStore((s) => s.setAutoLayoutSpacing);
  const defaultJournalPreset = useWorkspaceStore((s) => s.defaultJournalPreset);
  const setDefaultJournalPreset = useWorkspaceStore((s) => s.setDefaultJournalPreset);
  const defaultExportDpi = useWorkspaceStore((s) => s.defaultExportDpi);
  const setDefaultExportDpi = useWorkspaceStore((s) => s.setDefaultExportDpi);
  const defaultExportBg = useWorkspaceStore((s) => s.defaultExportBg);
  const setDefaultExportBg = useWorkspaceStore((s) => s.setDefaultExportBg);
  const renderStyle3D = useWorkspaceStore((s) => s.renderStyle3D);
  const setRenderStyle3D = useWorkspaceStore((s) => s.setRenderStyle3D);
  const viewer3dLowPower = useWorkspaceStore((s) => s.viewer3dLowPower);
  const setViewer3dLowPower = useWorkspaceStore((s) => s.setViewer3dLowPower);
  const resetAllSettings = useWorkspaceStore((s) => s.resetAllSettings);
  const startBackgroundTask = useWorkspaceStore((s) => s.startBackgroundTask);
  const finishBackgroundTask = useWorkspaceStore((s) => s.finishBackgroundTask);
  const [newMirrorInput, setNewMirrorInput] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateNotice, setUpdateNotice] = useState<string>('');
  const favoriteCount = useWorkspaceStore((s) => s.favoriteEntries.length);
  const exportFavoritesJson = useWorkspaceStore((s) => s.exportFavoritesJson);
  const importFavoritesJson = useWorkspaceStore((s) => s.importFavoritesJson);
  const clearAllFavorites = useWorkspaceStore((s) => s.clearAllFavorites);
  const favImportInputRef = useRef<HTMLInputElement>(null);
  const [confirmClearFavs, setConfirmClearFavs] = useState(false);
  const runtimePlatform = useWorkspaceStore((s) => s.runtimePlatform);
  const portableInfo = useWorkspaceStore((s) => s.portableInfo);
  const activatePortableMode = useWorkspaceStore((s) => s.activatePortableMode);
  const computeSettings = useWorkspaceStore((s) => s.computeSettings);
  const updateComputeSettings = useWorkspaceStore((s) => s.updateComputeSettings);
  const computeCacheStats = useWorkspaceStore((s) => s.computeCacheStats);
  const computeHardwareInfo = useWorkspaceStore((s) => s.computeHardwareInfo);
  const refreshComputeMeta = useWorkspaceStore((s) => s.refreshComputeMeta);
  const clearLocalComputeCache = useWorkspaceStore((s) => s.clearLocalComputeCache);
  const exportUserConfigJson = useWorkspaceStore((s) => s.exportUserConfigJson);
  const importUserConfigJson = useWorkspaceStore((s) => s.importUserConfigJson);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [configNotice, setConfigNotice] = useState<string>('');
  const [activeTab, setActiveTab] = useState<SettingsTabId>('appearance');
  const [settingsSearch, setSettingsSearch] = useState('');
  const [mirrorDrafts, setMirrorDrafts] = useState<string[]>(modelMirrorUrls);
  const isMobile = isMobileRuntime(runtimePlatform);


  useEffect(() => {
    if (!open) return;
    void refreshComputeMeta();
    setProxyDraftUrl(useWorkspaceStore.getState().networkProxyUrl);
    setMirrorDrafts(useWorkspaceStore.getState().modelMirrorUrls);
    if (isTauriRuntime()) {
      void getNetworkProxy().then((st) => {
        if (st) setProxyStatus(st);
      });
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen, refreshComputeMeta]);


  useEffect(() => {
    setMirrorDrafts(modelMirrorUrls);
  }, [modelMirrorUrls]);

  const isEn = nameDisplayLocale === 'en';
  const SETTINGS_TABS: Array<{ id: SettingsTabId; label: string; icon: React.ReactNode }> = [
    { id: 'appearance', label: isEn ? 'Appearance' : '外观', icon: <Palette className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'canvas', label: isEn ? 'Canvas' : '画布', icon: <LayoutGrid className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'units', label: isEn ? 'Export' : '导出', icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'compute', label: isEn ? 'Compute' : '计算', icon: <Zap className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'network', label: isEn ? 'Network' : '网络', icon: <Globe className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'data', label: isEn ? 'System' : '系统', icon: <Database className="w-3.5 h-3.5 shrink-0" /> },
  ];
  const matchedSettingsSearch = settingsSearch.trim()
    ? SETTINGS_SEARCH_INDEX.filter((item) => {
        const q = settingsSearch.trim().toLowerCase();
        return (
          item.titleZh.toLowerCase().includes(q) ||
          item.titleEn.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q)
        );
      })
    : [];

  if (!open) return null;
  const activeTheme = resolveTheme(themeId, customColors);
  const activeNodeBorders = resolveSemanticNodeBorders(activeTheme);
  const activeArrowStates = resolveSemanticArrowsAndStates(activeTheme);

  const handleExportTheme = async () => {
    const json = exportThemeJson(activeTheme, styleTone);
    const safeName = (activeTheme.name || 'custom').replace(/[^\w\u4e00-\u9fa5-]+/g, '-');
    await saveTextFile(
      `${safeName}.carbene-theme.json`,
      'Carbene 自定义主题文件 (.carbene-theme.json)',
      ['json'],
      json
    );
    setThemeNotice('已导出纯主题文件（含卡片语义边框色），不会包含其他设置。');
  };

  const handleImportThemeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseImportedThemeJson(text, {
        canvasBg: activeTheme.canvasBg,
        surface: activeTheme.surface,
        ink: activeTheme.ink,
        border: activeTheme.border,
        posterAccent: activeTheme.posterAccent,
        accent: activeTheme.accent,
        viewer3dBg: activeTheme.viewer3dBg,
        nodeBorderNormal: activeNodeBorders.normal,
        nodeBorderCatalyst: activeNodeBorders.catalyst,
        nodeBorderSolventConflict: activeNodeBorders.solventConflict,
        nodeBorderIntermediate: activeNodeBorders.intermediate,
        nodeBorderTransitionState: activeNodeBorders.transitionState,
        nodeBorderPhoton: activeNodeBorders.photon,
      });
      if (!parsed.ok) {
        setThemeNotice(`导入失败：${parsed.error}`);
        return;
      }
      applyImportedCustomTheme(parsed.colors, parsed.name, parsed.styleTone);
      setThemeNotice(`已导入并应用主题「${parsed.name}」。`);
    } catch {
      setThemeNotice('读取主题文件失败，请重试。');
    }
  };

  const handleExportConfig = async () => {
    const json = exportUserConfigJson();
    await saveTextFile('carbene-config.json', 'Carbene 完整配置文件 (.json)', ['json'], json);
    setConfigNotice('已导出完整配置文件（含外观、计算加速、镜像、AI 模型源与收藏夹）。');
  };

  const handleExportFavorites = async () => {
    const json = exportFavoritesJson();
    await saveTextFile('carbene-favorites.json', 'Carbene 收藏夹备份 (.json)', ['json'], json);
    setConfigNotice(`已独立导出收藏夹（共 ${favoriteCount} 项，含物质/反应/条件/图谱/草稿）。`);
  };

  const handleImportFavoritesFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importFavoritesJson(text);
      setConfigNotice(res.message);
    } catch {
      setConfigNotice('读取收藏夹文件失败');
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateNotice('');
    try {
      const info = await checkAppUpdate();
      setUpdateInfo(info);
      if (info.hasUpdate) {
        if (info.updateReason === 'newer_build') {
          const lSha = info.currentSha ? info.currentSha.slice(0, 7) : 'local';
          const rSha = info.latestSha ? info.latestSha.slice(0, 7) : 'remote';
          setUpdateNotice(
            isEn
              ? `New build pushed for v${info.latestVersion} (${lSha} → ${rSha})`
              : `发现 v${info.latestVersion} 新构建推送（${lSha} → ${rSha}）`
          );
        } else {
          setUpdateNotice(
            isEn
              ? `New version v${info.latestVersion} available (current v${info.currentVersion})`
              : `发现新版本 v${info.latestVersion}（当前 v${info.currentVersion}）`
          );
        }
      } else {
        setUpdateNotice(
          isEn
            ? `Up to date: v${info.currentVersion}${info.currentSha ? ` (${info.currentSha.slice(0, 7)})` : ''}`
            : `当前已是最新构建 v${info.currentVersion}${info.currentSha ? `（${info.currentSha.slice(0, 7)}）` : ''}`
        );
      }
    } catch (err) {
      setUpdateNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleApplyUpdate = async () => {
    if (!updateInfo) return;
    if (!updateInfo.downloadUrl) {
      window.open(updateInfo.releaseUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setApplyingUpdate(true);
    setUpdateProgress({ downloaded: 0, total: updateInfo.assetSize ?? 0, percent: 0 });
    setUpdateNotice(isEn ? 'Downloading update and verifying integrity…' : '正在下载新版程序并校验完整性，所有配置/模型/数据文件将完整保留…');
    startBackgroundTask('app-update', isEn ? `Download v${updateInfo.latestVersion}` : `下载更新 v${updateInfo.latestVersion}`, isEn ? 'In-place update keeping user data' : '原地无损更新，保留配置与数据');
    try {
      const msg = await downloadAndApplyUpdate(updateInfo.downloadUrl, {
        mirrorMode: modelMirrorMode,
        mirrorUrls: modelMirrorUrls,
      });
      setUpdateNotice(msg);
      finishBackgroundTask('app-update', { tone: 'success', message: `v${updateInfo.latestVersion} 更新已就绪` });
      if (isTauriRuntime()) {
        window.setTimeout(() => {
          void forceCloseMainWindow();
        }, 700);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateNotice(`${isEn ? 'Update failed: ' : '更新失败：'}${msg}`);
      finishBackgroundTask('app-update', { tone: 'error', message: `更新失败：${msg.slice(0, 40)}` });
    } finally {
      setApplyingUpdate(false);
      setUpdateProgress(null);
    }
  };

  const handleImportConfigFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importUserConfigJson(text);
      setConfigNotice(res.message);
    } catch {
      setConfigNotice('读取配置文件失败');
    }
    e.target.value = '';
  };


  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="cb-bauhaus-card w-full max-w-4xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 shrink-0">
            <Settings className="w-4 h-4 cb-text-danger" style={{ color: 'var(--cb-bauhaus-red)' }} />
            <span className="text-sm font-semibold text-slate-100">{isEn ? 'Settings' : '设置'}</span>
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-400 px-1.5 py-0.5 bg-slate-800">
              v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.1'}
            </span>
          </div>
          <div className="relative flex-1 max-w-xs">
            <input
              type="search"
              value={settingsSearch}
              onChange={(e) => setSettingsSearch(e.target.value)}
              placeholder={isEn ? 'Search settings…' : '搜索设置项（如 Clar / 粗细 / 托盘）…'}
              aria-label={isEn ? 'Search settings' : '搜索设置项'}
              className="w-full h-7 px-2.5 text-xs bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-slate-100 placeholder:text-slate-500 outline-none focus:border-[color:var(--cb-accent)]"
            />
            {settingsSearch.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-8 z-30 max-h-60 overflow-y-auto bg-slate-900 border border-slate-700 shadow-xl">
                {matchedSettingsSearch.length === 0 ? (
                  <div className="px-3 py-2 text-[11px] text-slate-400">
                    {isEn ? 'No matching settings' : '未找到匹配的设置项'}
                  </div>
                ) : (
                  matchedSettingsSearch.map((item) => {
                    const tabMeta = SETTINGS_TABS.find((t) => t.id === item.tab);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.tab);
                          setSettingsSearch('');
                        }}
                        className="w-full px-2.5 py-1.5 text-left hover:bg-[var(--cb-surface-alt)] flex items-center justify-between gap-2 text-xs border-b border-slate-800/60 last:border-b-0"
                      >
                        <span className="text-slate-100 truncate">
                          {isEn ? item.titleEn : item.titleZh}
                        </span>
                        <span className="shrink-0 text-[10px] px-1.5 py-0.5 bg-slate-800 text-slate-300">
                          {tabMeta?.label ?? item.tab}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="cb-btn-ghost p-1 text-slate-400 hover:text-slate-100 shrink-0"
            title="关闭设置（Esc）"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* 桌面端左侧分类导航 / 移动端顶部横滑标签 */}
          <nav className="shrink-0 md:w-44 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-950/70 p-2 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto">
            {SETTINGS_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-2.5 py-2 text-xs whitespace-nowrap shrink-0 text-left transition-colors ${
                    active
                      ? 'cb-major-active font-semibold'
                      : 'cb-btn-ghost text-slate-300'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* 右侧内容区 + 置顶统一提示栏 */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            {(themeNotice || configNotice) && (
              <div className="shrink-0 px-4 py-2 border-b border-slate-800 bg-slate-950/90 flex items-center justify-between gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-success">
                <span className="truncate">{themeNotice || configNotice}</span>
                <button
                  type="button"
                  onClick={() => { setThemeNotice(''); setConfigNotice(''); }}
                  className="text-slate-400 hover:text-slate-100 shrink-0"
                  title="关闭提示"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex-1 min-h-0 p-4 overflow-y-auto space-y-5">
              {activeTab === 'appearance' && (
                <>
          {/* 上 1：界面语言 */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Languages className="w-3.5 h-3.5 cb-text-accent" />
                {isEn ? 'Interface Language' : '界面语言'}
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {isEn ? 'English' : '中文'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {([
                ['zh', '中文', '界面与卡片主标题优先中文常用名，副标题优先中文系统/标准名；缺失时回退英文'],
                ['en', 'English', 'English UI & English common/IUPAC card names (fallback to Chinese if missing)'],
              ] as const).map(([val, lbl, tip]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setNameDisplayLocale(val)}
                  title={tip}
                  className={`px-2 py-1.5 text-xs text-center transition-colors ${
                    nameDisplayLocale === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="mt-1.5 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
              {isEn
                ? 'Switches workspace UI and molecule card naming between English and Chinese.'
                : '同步切换工作台界面语言与卡片命名（主标题常用名优先，副标题系统/标准名优先）。'}
            </div>
          </section>
          {/* 上 2：屏幕布局 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 cb-text-accent" />
                {isEn ? 'Screen Layout' : '屏幕布局'}
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {viewportLayoutMode === 'auto'
                  ? (isEn ? 'Auto' : '自动')
                  : viewportLayoutMode === 'portrait'
                    ? (isEn ? 'Portrait' : '竖屏')
                    : (isEn ? 'Landscape' : '横屏')}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                ['auto', isEn ? 'Auto' : '自动', isEn ? 'Follow window aspect ratio' : '随屏幕方向与宽度自动切换竖屏/横屏排版'],
                ['portrait', isEn ? 'Portrait' : '竖屏', isEn ? 'Force compact portrait layout' : '强制采用移动竖屏紧凑排版'],
                ['landscape', isEn ? 'Landscape' : '横屏', isEn ? 'Force desktop landscape layout' : '强制采用横屏桌面排版'],
              ] as const).map(([val, lbl, tip]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setViewportLayoutMode(val)}
                  title={tip}
                  className={`px-2 py-1.5 text-xs text-center transition-colors ${
                    viewportLayoutMode === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </section>
          {/* 风格切换 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="bg-slate-950 px-3 py-2.5 flex items-center justify-between gap-2.5">
            <div className="text-xs font-semibold text-slate-100">{isEn ? 'Style' : '风格'}</div>
            <div className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setStyleTone('vivid')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                  styleTone === 'vivid' ? 'cb-block-active' : 'cb-btn-secondary'
                }`}
              >
                {isEn ? 'Vivid' : '鲜明'}
              </button>
              <button
                type="button"
                onClick={() => setStyleTone('plain')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                  styleTone === 'plain' ? 'cb-block-active' : 'cb-btn-secondary'
                }`}
              >
                {isEn ? 'Plain' : '朴素'}
              </button>
            </div>
            </div>
          </section>
          {/* 内置配色（跟随上方风格筛选，消除重复分组标题） */}
          <section>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {THEME_PRESETS.filter((p) => p.styleTone === styleTone).map((preset) => {
                const active = themeId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setThemePreset(preset.id)}
                    className={`cb-theme-card text-left p-2.5 transition-colors ${active ? 'cb-theme-card-active' : ''}`}
                  >
                    <div
                      className="h-9 mb-2 p-1.5 flex items-center justify-between cb-keep-border border"
                      style={{
                        backgroundColor: preset.canvasBg,
                        borderColor: preset.border,
                      }}
                    >
                      <div
                        className="h-full w-12 flex items-center justify-center text-[calc(0.625rem*var(--cb-text-scale))] font-bold font-mono"
                        style={{
                          backgroundColor: preset.styleTone === 'vivid' ? preset.ink : preset.surfaceAlt,
                          color: preset.styleTone === 'vivid' ? preset.surface : preset.ink,
                        }}
                      >
                        Cb
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="w-3.5 h-3.5" style={{ backgroundColor: preset.posterAccent }} />
                        <span className="w-3.5 h-3.5" style={{ backgroundColor: preset.accent }} />
                        <span className="w-3.5 h-3.5" style={{ backgroundColor: preset.ink }} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-slate-100">{preset.name}</span>
                      {active && (
                        <Check className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
          {/* 界面缩放 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Maximize className="w-3.5 h-3.5 cb-text-accent" />
                界面缩放
              </div>
              <button
                type="button"
                onClick={resetScale}
                disabled={uiScale === 1 && textScale === 1}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] disabled:opacity-40"
              >
                <RotateCcw className="w-3 h-3" />
                重置
              </button>
            </div>

            {/* 界面整体缩放 */}
            <div className="bg-slate-950/60 px-3 py-2.5 mb-2">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Maximize className="w-3 h-3 cb-text-accent" />
                  整体缩放
                </div>
                <span
                  className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-accent"
                >
                  {Math.round(uiScale * 100)}%
                </span>
              </div>
              <div className="flex flex-wrap gap-1 mb-2">
                {UI_SCALE_PRESETS.map((preset) => {
                  const active = Math.abs(uiScale - preset.value) < 0.001;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setUiScale(preset.value)}
                      className={`px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        active ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {preset.label} {Math.round(preset.value * 100)}%
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={75}
                max={200}
                step={5}
                value={Math.round(uiScale * 100)}
                onChange={(e) => setUiScale(Number(e.target.value) / 100)}
                className="w-full cursor-pointer"
                style={{ accentColor: 'var(--cb-accent)' }}
                aria-label="整体缩放"
              />
            </div>

            {/* 文字大小 */}
            <div className="bg-slate-950/60 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Type className="w-3 h-3 cb-text-accent" />
                  文字大小
                </div>
                <span
                  className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-accent"
                >
                  {Math.round(textScale * 100)}%
                </span>
              </div>
              <div className="flex flex-wrap gap-1 mb-2">
                {TEXT_SCALE_PRESETS.map((preset) => {
                  const active = Math.abs(textScale - preset.value) < 0.001;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setTextScale(preset.value)}
                      className={`px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        active ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {preset.label} {Math.round(preset.value * 100)}%
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={80}
                max={180}
                step={5}
                value={Math.round(textScale * 100)}
                onChange={(e) => setTextScale(Number(e.target.value) / 100)}
                className="w-full cursor-pointer"
                style={{ accentColor: 'var(--cb-accent)' }}
                aria-label="文字大小"
              />
            </div>
          </section>
          {/* 自定义配色 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                自定义配色
                {themeId === 'custom' && (
                  <span className="cb-pill-accent px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                    使用中
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                <button
                  type="button"
                  onClick={() => void handleExportTheme()}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  title="导出当前主题配色为独立 .carbene-theme.json 文件"
                >
                  <Download className="w-3 h-3" />
                  导出主题
                </button>
                <button
                  type="button"
                  onClick={() => importThemeInputRef.current?.click()}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  title="导入 .carbene-theme.json 主题文件（不影响其他系统配置）"
                >
                  <Upload className="w-3 h-3" />
                  导入主题
                </button>
                <input
                  ref={importThemeInputRef}
                  type="file"
                  accept=".json,.carbene-theme.json,application/json"
                  className="hidden"
                  onChange={(e) => void handleImportThemeFile(e)}
                />
                <button
                  type="button"
                  onClick={() => setThemePreset(DEFAULT_THEME_ID)}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  <RotateCcw className="w-3 h-3" />
                  恢复默认
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {CUSTOM_FIELD_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1.5">
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-400">
                    {group.title}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.fields.map((field) => {
                      const value =
                        field.key === 'nodeBorderNormal'
                          ? activeNodeBorders.normal
                          : field.key === 'nodeBorderCatalyst'
                            ? activeNodeBorders.catalyst
                            : field.key === 'nodeBorderSolventConflict'
                              ? activeNodeBorders.solventConflict
                              : field.key === 'nodeBorderIntermediate'
                                ? activeNodeBorders.intermediate
                                : field.key === 'nodeBorderTransitionState'
                                  ? activeNodeBorders.transitionState
                                  : field.key === 'nodeBorderPhoton'
                                    ? activeNodeBorders.photon
                                    : field.key === 'arrowDefault'
                                      ? activeArrowStates.arrowDefault
                                      : field.key === 'arrowActive'
                                        ? activeArrowStates.arrowActive
                                        : field.key === 'arrowNuclear'
                                          ? activeArrowStates.arrowNuclear
                                          : field.key === 'semSuccess'
                                            ? activeArrowStates.semSuccess
                                            : field.key === 'semWarning'
                                              ? activeArrowStates.semWarning
                                              : field.key === 'semDanger'
                                                ? activeArrowStates.semDanger
                                                : field.key === 'semKinetics'
                                                  ? activeArrowStates.semKinetics
                                                  : activeTheme[field.key];
                      return (
                        <label
                          key={field.key}
                          className="flex items-center justify-between gap-2 bg-slate-950/60 px-3 py-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-100">{field.label}</div>
                            <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 truncate">
                              {field.desc}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 uppercase">
                              {value}
                            </span>
                            <input
                              type="color"
                              value={value}
                              onChange={(e) => {
                                const next = e.target.value;
                                updateCustomColor(field.key, next);
                                if (field.key === 'nodeBorderIntermediate') {
                                  updateCustomColor('nodeBorderTransitionState', next);
                                }
                              }}
                              className="w-7 h-7 cursor-pointer cb-keep-border border border-[var(--cb-border)] bg-transparent p-0"
                            />
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
                </>
              )}

              {activeTab === 'canvas' && (
                <>
          {/* 卡片显示与状态指示灯设置（归入「画布」） */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 cb-text-accent" />
                卡片显示与状态指示灯
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                默认：{cardFormulaMode === 'condensed' ? '结构简式' : cardFormulaMode === 'molecular' ? '分子式' : '实验式'} · 亮灯 {statusLightDurationSec}s
              </span>
            </div>

            <div className="bg-slate-950/60 p-3 space-y-3">
              <div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 mb-1.5">
                  卡片默认化学式
                </div>
                <div className="cb-seg-group w-full grid grid-cols-3">
                  {([
                    ['condensed', '结构简式', '有机物优先显示结构简式，复杂大分子单行省略、单击展开'],
                    ['molecular', '分子式', '显示标准规范分子式（不含无顺序 Hill 写法）'],
                    ['empirical', '实验式', '显示最简整数比实验式'],
                  ] as const).map(([val, lbl, tip]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setCardFormulaMode(val)}
                      title={tip}
                      className={`px-2 py-1.5 text-xs text-center ${
                        cardFormulaMode === val ? 'cb-block-active font-semibold' : 'cb-seg-item'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-slate-800/70">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={cardShowMw}
                    onChange={(e) => setCardShowMw(e.target.checked)}
                    className="accent-[var(--cb-accent)]"
                  />
                  显示分子量 (MW)
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={cardShowHillFormula}
                    onChange={(e) => setCardShowHillFormula(e.target.checked)}
                    className="accent-[var(--cb-accent)]"
                  />
                  附加显示 Hill 分子式
                </label>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-800/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">
                    {isEn
                      ? `Superatom Abbreviations (IUPAC GR-2.3 · ${enabledSuperatoms.length}/${SUPERATOM_CATALOG.length})`
                      : `超原子缩写基团（IUPAC GR-2.3 · 已启用 ${enabledSuperatoms.length}/${SUPERATOM_CATALOG.length}）`}
                  </span>
                  <div className="inline-flex items-center gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setEnabledSuperatoms(SUPERATOM_CATALOG.map((x) => x.abbr))}
                      className="px-1.5 py-0.5 rounded border cb-btn-secondary"
                    >
                      {isEn ? 'All' : '全选'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnabledSuperatoms([])}
                      className="px-1.5 py-0.5 rounded border cb-btn-secondary"
                    >
                      {isEn ? 'None' : '全不选'}
                    </button>
                    <button
                      type="button"
                      onClick={resetEnabledSuperatoms}
                      className="px-1.5 py-0.5 rounded border cb-btn-secondary"
                    >
                      {isEn ? 'Reset' : '默认'}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {SUPERATOM_CATALOG.map((item) => {
                    const active = enabledSuperatoms.includes(item.abbr);
                    return (
                      <button
                        key={item.abbr}
                        type="button"
                        onClick={() => toggleSuperatomAbbr(item.abbr)}
                        title={
                          item.elementCollision
                            ? isEn
                              ? `${item.label} (auto-suppressed with lanthanides/actinides/In)`
                              : `${item.label}（含镧系/锕系/铟等重金属时自动禁用防撞车）`
                            : `${item.label} / ${item.leftLabel}`
                        }
                        className={`px-1.5 py-0.5 rounded border font-mono text-[11px] transition-colors ${
                          active ? 'cb-block-active font-semibold' : 'cb-btn-secondary opacity-65'
                        }`}
                      >
                        {item.label}
                        {item.elementCollision ? '*' : ''}
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] text-slate-500">
                  {isEn
                    ? '* Auto-suppressed in lanthanide/actinide/heavy-metal complexes. Smart mode keeps aromatic rings expanded when Delocalized Π or Heatmaps are ON.'
                    : '* 含镧系/锕系/铟等元素时自动展开防元素符号撞车；智能模式下开启大 Π 键或电子密度热图时自动展开相关基团，且绝不影响底层原子计算与系统命名。'}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-800/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">
                    {isEn ? 'Aromaticity Display Style' : '芳香性显示风格'}
                  </span>
                  <span className="text-xs font-medium text-slate-100 inline-flex items-center gap-1">
                    {isEn
                      ? AROMATICITY_STYLE_META[aromaticityDisplayStyle].en
                      : AROMATICITY_STYLE_META[aromaticityDisplayStyle].zh}
                    {aromaticityDisplayStyle === 'original' && (
                      <span className="px-1 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[9px] text-slate-400">
                        {isEn ? 'Default' : '默认'}
                      </span>
                    )}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={AROMATICITY_STYLE_ORDER.length - 1}
                  step={1}
                  value={Math.max(0, AROMATICITY_STYLE_ORDER.indexOf(aromaticityDisplayStyle))}
                  onChange={(e) => {
                    const nextStyle = AROMATICITY_STYLE_ORDER[Number(e.target.value)] ?? 'original';
                    setAromaticityDisplayStyle(nextStyle);
                  }}
                  className="w-full accent-[var(--cb-accent)] cursor-pointer"
                  aria-label={isEn ? 'Aromaticity display style' : '芳香性显示风格（原创 / Kekulé / Robinson / Thiele / Clar / Clar+）'}
                />
                <div className="grid grid-cols-6 gap-1">
                  {AROMATICITY_STYLE_ORDER.map((stKey) => {
                    const meta = AROMATICITY_STYLE_META[stKey];
                    const active = aromaticityDisplayStyle === stKey;
                    return (
                      <button
                        key={stKey}
                        type="button"
                        onClick={() => setAromaticityDisplayStyle(stKey)}
                        className={`px-1 py-0.5 rounded text-[10px] border transition-colors whitespace-nowrap text-center ${
                          active
                            ? 'bg-[var(--cb-accent)] text-white border-[color:var(--cb-accent)] font-semibold'
                            : 'bg-[var(--cb-surface-alt)] text-slate-300 border-[color:var(--cb-border)] hover:text-slate-100'
                        }`}
                      >
                        {isEn ? meta.en : meta.zh}
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] text-slate-500 leading-snug">
                  {isEn
                    ? AROMATICITY_STYLE_META[aromaticityDisplayStyle].descEn
                    : AROMATICITY_STYLE_META[aromaticityDisplayStyle].descZh}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-800/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">
                    {isEn
                      ? 'Line Thickness Scale (bonds / delocalized arcs / Clar arrows / brackets)'
                      : '粗细倍率（键 / 离域弧 / Clar 箭头 / 方括号 · 同时缩放图面键距、字体粗细与字号）'}
                  </span>
                  <span className="font-mono text-xs text-slate-200 inline-flex items-center gap-1">
                    {Math.min(2.0, bondStrokeWidth).toFixed(1)}×
                    {Math.abs(bondStrokeWidth - 1.0) < 0.001 && (
                      <span className="px-1 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[9px] text-slate-400 font-sans">
                        {isEn ? 'Default' : '默认'}
                      </span>
                    )}
                  </span>
                </div>
                <div className="relative pb-2.5">
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    value={bondStrokeWidth}
                    onChange={(e) => setBondStrokeWidth(Number(e.target.value))}
                    className="w-full accent-[var(--cb-accent)] cursor-pointer"
                    aria-label={isEn ? 'Line Thickness Scale (0.5x to 2.0x)' : '粗细倍率（0.5×–2.0×，1.0× = 1.0 px 标准键宽，同时缩放图面键距、字体粗细与字号）'}
                  />
                  <svg
                    width="10"
                    height="5"
                    viewBox="0 0 10 5"
                    shapeRendering="geometricPrecision"
                    className="pointer-events-none absolute bottom-0 -translate-x-1/2 block"
                    style={{ left: 'calc((100% - 14px) / 3 + 7px)' }}
                    aria-hidden="true"
                  >
                    <polygon points="0,5 5,0 10,5" fill="var(--cb-accent)" />
                  </svg>
                </div>
              </div>

              <HalfLifeThresholdSetting />
              <RuntimeCapabilityCard />

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/70">
                <span className="text-xs text-slate-300">
                  状态指示灯时长
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="range"
                    min={1}
                    max={15}
                    step={1}
                    value={statusLightDurationSec}
                    onChange={(e) => setStatusLightDurationSec(Number(e.target.value))}
                    className="w-28 accent-[var(--cb-accent)]"
                  />
                  <span className="font-mono text-xs text-slate-200 w-8 text-right">
                    {statusLightDurationSec}s
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 工作区与默认布局（无冗余停靠策略） */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <LayoutGrid className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
              工作区与默认布局
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-200">启动时默认布局</span>
                <div className="inline-flex border border-[color:var(--cb-border)] overflow-hidden">
                  {(
                    [
                      ['remember', '记忆上次'],
                      ['fullscreen', '全屏'],
                      ['single', '单栏'],
                      ['multi', '多栏'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setStartupLayoutPref(id)}
                      className={`px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium transition-colors ${
                        startupLayoutPref === id ? 'cb-block-active font-semibold' : 'bg-[var(--cb-surface)] text-[var(--cb-ink)] hover:bg-[var(--cb-surface-alt)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Show canvas dot grid' : '显示画布点阵背景'}</span>
                <button
                  type="button"
                  onClick={() => setShowCanvasDotGrid(!showCanvasDotGrid)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    showCanvasDotGrid ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {showCanvasDotGrid ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Auto-optimize new cards (2D/3D)' : '新增卡片自动进入 2D/3D 优化队列'}</span>
                <button
                  type="button"
                  onClick={() =>
                    updateComputeSettings({
                      autoOptimizeOnCanvasUpdate: !computeSettings.autoOptimizeOnCanvasUpdate,
                    })
                  }
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    computeSettings.autoOptimizeOnCanvasUpdate ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {computeSettings.autoOptimizeOnCanvasUpdate ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-200">{isEn ? 'Polymer bracket degree symbol' : '聚合物括号聚合度符号'}</span>
                <div className="inline-flex border border-[color:var(--cb-border)] overflow-hidden">
                  {(['n', 'm', 'x'] as const).map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setPolymerDegreeSymbol(sym)}
                      className={`px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono italic transition-colors ${
                        polymerDegreeSymbol === sym ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {sym}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-200">{isEn ? '3D polymer oligomer length' : '聚合物 3D 寡聚展示链长'}</span>
                <div className="inline-flex border border-[color:var(--cb-border)] overflow-hidden">
                  {([3, 6, 9] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setPolymerOligomerUnits(u)}
                      className={`px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono transition-colors ${
                        polymerOligomerUnits === u ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {u}{isEn ? '-mer' : ' 聚体'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">打开反应边自动计算 ΔG</span>
                <button
                  type="button"
                  onClick={() => setAutoComputeDeltaG(!autoComputeDeltaG)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    autoComputeDeltaG ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {autoComputeDeltaG ? '开' : '关'}
                </button>
              </div>
              <div className="pt-2 border-t border-slate-800/80 flex justify-end">
                <button
                  type="button"
                  onClick={() => resetWorkspaceLayout()}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium"
                >
                  <RotateCcw className="w-3 h-3" />
                  重置所有面板与浮窗位置
                </button>
              </div>
            </div>
          </section>

          {/* 启动记忆与自动保存（从旧数据栏归入「画布」） */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
              启动记忆与自动保存
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">保留上次启用的组件</span>
                <button
                  type="button"
                  onClick={() => setRememberLastWidgets(!rememberLastWidgets)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    rememberLastWidgets ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {rememberLastWidgets ? '开' : '关'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">保留上次设定的外观</span>
                <button
                  type="button"
                  onClick={() => setRememberLastDisplay(!rememberLastDisplay)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    rememberLastDisplay ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {rememberLastDisplay ? '开' : '关'}
                </button>
              </div>
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">自动保存间隔</span>
                  <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                    {autosaveIntervalSec <= 0
                      ? '关闭'
                      : autosaveIntervalSec >= 60
                        ? `${Math.round(autosaveIntervalSec / 60)} 分钟`
                        : `${autosaveIntervalSec} 秒`}
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {(
                    [
                      [0, '关闭'],
                      [15, '15 秒'],
                      [30, '30 秒'],
                      [60, '1 分钟'],
                      [180, '3 分钟'],
                      [300, '5 分钟'],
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
                  <span className="text-slate-300">自动保存保留数量</span>
                  <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                    {autosaveMaxCount} 份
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
                      {cnt} 份
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          {/* 画布与编辑设置（从计算与加速独立拆出） */}
          {!isMobile && (
          <section className="space-y-2.5 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 cb-text-accent" />
              画布与编辑设置
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-slate-200">画布更新自动优化</span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                    修改分子后后台自动刷新 3D 构象与热力学缓存
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateComputeSettings({
                      autoOptimizeOnCanvasUpdate: !computeSettings.autoOptimizeOnCanvasUpdate,
                    })
                  }
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors shrink-0 ${
                    computeSettings.autoOptimizeOnCanvasUpdate
                      ? 'cb-block-active'
                      : 'cb-btn-secondary'
                  }`}
                >
                  {computeSettings.autoOptimizeOnCanvasUpdate ? '开' : '关'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-slate-200">每步绘制均规范化</span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                    2D 编辑器中每完成一步绘键/增删立即规范化并锚定当前原子，保持顺反与手性
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateComputeSettings({
                      autoRegularizeOnEveryEdit: !computeSettings.autoRegularizeOnEveryEdit,
                    })
                  }
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors shrink-0 ${
                    computeSettings.autoRegularizeOnEveryEdit
                      ? 'cb-block-active'
                      : 'cb-btn-secondary'
                  }`}
                >
                  {computeSettings.autoRegularizeOnEveryEdit ? '开' : '关'}
                </button>
              </div>

              <label className="flex items-center justify-between gap-2 text-slate-300 pt-0.5">
                <span>自动优化最大原子数</span>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={computeSettings.autoOptimizeMaxAtoms}
                  onChange={(e) =>
                    updateComputeSettings({
                      autoOptimizeMaxAtoms: Number(e.target.value) || 100,
                      autoOptimizeMaxAtomsUserSet: true,
                    })
                  }
                  className="w-16 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                />
              </label>
            </div>
          </section>
          )}
          {/* 画布与关闭 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5"><LayoutGrid className="w-3.5 h-3.5 shrink-0 cb-text-accent" />画布与关闭</div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">关闭行为</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['ask', '逐个询问'], ['autosave_exit', '自动保存后退出']] as const).map(([val, lbl]) => (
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
                <span className="text-slate-300">撤销上限</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([50, 100, 200] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUndoLimit(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        undoLimit === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val} 步
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">自动排版间距</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['compact', '紧凑'], ['standard', '标准'], ['relaxed', '宽松']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAutoLayoutSpacing(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        autoLayoutSpacing === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          {/* 3D 查看器 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5"><Monitor className="w-3.5 h-3.5 shrink-0 cb-text-accent" />3D 查看器</div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">默认样式</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['ball-stick', '球棍'], ['stick', '棍状'], ['sphere', '空间填充']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRenderStyle3D(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        renderStyle3D === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">低功耗模式</span>
                <button
                  type="button"
                  onClick={() => setViewer3dLowPower(!viewer3dLowPower)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors ${
                    viewer3dLowPower ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {viewer3dLowPower ? '开' : '关'}
                </button>
              </div>
            </div>
          </section>
                </>
              )}

              {activeTab === 'units' && (
                <>
          {/* 单位制 */}
          <section className="space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5"><SlidersHorizontal className="w-3.5 h-3.5 shrink-0 cb-text-accent" />单位制</div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">温度</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['C', '°C'], ['K', 'K']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitTemp(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitTemp === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">压力</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {(['atm', 'kPa', 'bar'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitPressure(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitPressure === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">物质的量</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {(['mmol', 'mol'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitAmount(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitAmount === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">质量</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {(['g', 'mg'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitMass(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitMass === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">能量</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {(['kJ/mol', 'kcal/mol'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitEnergy(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitEnergy === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          {/* 2D 与导出 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5"><Download className="w-3.5 h-3.5 shrink-0 cb-text-accent" />2D 与导出</div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">默认期刊风格</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['acs', 'ACS'], ['rsc', 'RSC'], ['nature', 'Nature'], ['angewandte', 'Angew']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDefaultJournalPreset(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        defaultJournalPreset === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">导出分辨率</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([150, 300, 600] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDefaultExportDpi(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        defaultExportDpi === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val} DPI
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">导出背景</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['transparent', '透明'], ['white', '纯白'], ['theme', '画布色']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDefaultExportBg(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        defaultExportBg === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
                </>
              )}

              {activeTab === 'compute' && (
                <>
          {/* 计算与加速设置 */}
          {!isMobile && (
          <section className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 cb-text-accent" />
                计算与加速设置
              </div>
              {computeHardwareInfo && (
                <span
                  className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono ${
                    computeHardwareInfo.activeOnnxDevice.toLowerCase().includes('directml') ||
                    (computeHardwareInfo.dmlSupported && computeSettings.hardwareAccel)
                      ? 'cb-pill-success'
                      : 'cb-btn-secondary'
                  }`}
                >
                  {computeHardwareInfo.activeOnnxDevice.toLowerCase().includes('directml')
                    ? computeHardwareInfo.activeOnnxDevice
                    : computeHardwareInfo.dmlSupported && computeSettings.hardwareAccel
                      ? 'GPU · DirectML (已就绪)'
                      : computeHardwareInfo.dmlSupported
                        ? 'CPU (已手动关闭 GPU)'
                        : 'CPU (未检测到 DirectML DLL)'}
                </span>
              )}
            </div>

            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-slate-200">ONNX 硬件加速 (GPU · DirectML)</span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                    加速本地 ReactionT5 / GraphEdit / GNN 神经模型推理（GFN2-xTB 为 CPU 量化程序）
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateComputeSettings({
                      hardwareAccel: !computeSettings.hardwareAccel,
                    })
                  }
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors shrink-0 ${
                    computeSettings.hardwareAccel ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {computeSettings.hardwareAccel ? '开' : '关'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-slate-300 pt-0.5">
                <span>线程调度模式</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['smart', '智能'],
                    ['manual', '手动'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateComputeSettings({ threadMode: val })}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        computeSettings.threadMode === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {computeSettings.threadMode === 'manual' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between gap-2 text-slate-300">
                    <span>单任务线程数</span>
                    <input
                      type="number"
                      min={1}
                      max={64}
                      value={computeSettings.manualThreads}
                      onChange={(e) =>
                        updateComputeSettings({
                          manualThreads: Number(e.target.value) || 4,
                        })
                      }
                      className="w-16 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-slate-300">
                    <span>最大并发任务数</span>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={computeSettings.maxConcurrency}
                      onChange={(e) =>
                        updateComputeSettings({
                          maxConcurrency: Number(e.target.value) || 2,
                        })
                      }
                      className="w-16 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                  </label>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between gap-2 text-slate-300">
                  <span>优化超时上限</span>
                  <span className="inline-flex items-center gap-1">
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={computeSettings.optTimeoutSecs}
                      onChange={(e) =>
                        updateComputeSettings({
                          optTimeoutSecs: Number(e.target.value) || 30,
                        })
                      }
                      className="w-14 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                    <span className="text-slate-500">秒</span>
                  </span>
                </label>
                <label className="flex items-center justify-between gap-2 text-slate-300">
                  <span>反应路径超时上限</span>
                  <span className="inline-flex items-center gap-1">
                    <input
                      type="number"
                      min={10}
                      max={300}
                      value={computeSettings.pathTimeoutSecs}
                      onChange={(e) =>
                        updateComputeSettings({
                          pathTimeoutSecs: Number(e.target.value) || 60,
                        })
                      }
                      className="w-14 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                    <span className="text-slate-500">秒</span>
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">3D 反应路径模式</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['auto', '自动升级'],
                    ['fast-only', '仅快速物理路径'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateComputeSettings({ trajectoryPathMode: val })}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        computeSettings.trajectoryPathMode === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">单分子默认环境</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['follow', '跟随反应条件'],
                    ['gas', '气相'],
                    ['water', '水溶液'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateComputeSettings({ defaultMoleculeEnv: val })}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        computeSettings.defaultMoleculeEnv === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Default reaction temperature' : '新反应默认温度'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([25, 60, 80, 100] as const).map((tC) => (
                    <button
                      key={tC}
                      type="button"
                      onClick={() => setDefaultReactionTempC(tC)}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono transition-colors ${
                        defaultReactionTempC === tC
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tC}°C
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-300">{isEn ? 'Default reaction solvent' : '新反应默认溶剂'}</span>
                <div className="inline-flex flex-wrap rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['neat', isEn ? 'Neat' : '无溶剂'],
                    ['water', isEn ? 'Water' : '水'],
                    ['ethanol', isEn ? 'EtOH' : '乙醇'],
                    ['toluene', isEn ? 'Tol' : '甲苯'],
                    ['thf', 'THF'],
                    ['dmf', 'DMF'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDefaultReactionSolvent(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        defaultReactionSolvent === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">默认理论级别</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['gfn2', 'GFN2-xTB'],
                    ['gfnff', 'GFN-FF'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateComputeSettings({ defaultTheoryLevel: val })}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        computeSettings.defaultTheoryLevel === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                <div className="text-slate-300">
                  <span>本地计算缓存</span>
                  <span className="ml-2 font-mono text-slate-400 text-[calc(0.625rem*var(--cb-text-scale))]">
                    {computeCacheStats
                      ? `${computeCacheStats.optEntries + computeCacheStats.pathEntries} 项 · ${formatBytesCompact(computeCacheStats.totalBytes)}`
                      : '0 项 · 0 B'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void clearLocalComputeCache().then(() => setConfigNotice('已清空本地计算缓存'))
                  }
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  <Trash2 className="w-3 h-3" />
                  清空缓存
                </button>
              </div>
            </div>
          </section>
          )}

          {/* 构造异构体枚举设置（全平台可见） */}
          <section className="space-y-2.5 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <LayoutGrid className="w-3.5 h-3.5 cb-text-accent" />
              构造异构体枚举设置
            </div>
            <div className="bg-slate-950/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">每批自动枚举上限</span>
                <div className="cb-seg-group" role="group" aria-label="每批自动枚举上限">
                  {([50, 100, 200] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setIsomerBatchSize(n)}
                      className={`px-2.5 py-0.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono whitespace-nowrap ${
                        isomerBatchSize === n ? 'cb-block-active font-semibold' : 'cb-seg-item'
                      }`}
                    >
                      {n} 个
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 leading-relaxed">
                对任意有机分子式分批执行图论构造异构枚举；达到单批上限后自动暂停，可在「异构与共振」弹窗点击「继续枚举」按需追加，避免大分子组合爆炸卡顿。
              </p>
            </div>
          </section>
                </>
              )}

              {activeTab === 'network' && (
                <>
          {/* 网络代理 */}
          {!isMobile && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 cb-text-accent" />
                网络代理
              </div>
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => {
                    void setNetworkProxy(networkProxyMode, proxyDraftUrl).then((st) => {
                      if (st) setProxyStatus(st);
                    });
                  }}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  title="重新探测系统代理并同步生效"
                >
                  <RefreshCw className="w-3 h-3" />
                  刷新探测
                </button>
              )}
            </div>

            <div className="bg-slate-950/60 p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  ['none', '无', '禁用代理，所有请求强制直连'],
                  ['system', '系统代理', '自动读取系统代理与环境变量（HTTP_PROXY / HTTPS_PROXY）'],
                  ['manual', '手动填写', '使用下方填写的 HTTP / HTTPS / SOCKS5 代理地址'],
                ] as const).map(([val, lbl, tip]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setNetworkProxyMode(val);
                      if (isTauriRuntime()) {
                        void setNetworkProxy(val, proxyDraftUrl).then((st) => {
                          if (st) setProxyStatus(st);
                        });
                      }
                    }}
                    title={tip}
                    className={`px-2 py-1.5 text-xs text-center transition-colors ${
                      networkProxyMode === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {networkProxyMode === 'manual' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={proxyDraftUrl}
                    onChange={(e) => setProxyDraftUrl(e.target.value)}
                    onBlur={() => {
                      setNetworkProxyUrl(proxyDraftUrl);
                      if (isTauriRuntime()) {
                        void setNetworkProxy('manual', proxyDraftUrl).then((st) => {
                          if (st) setProxyStatus(st);
                        });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setNetworkProxyUrl(proxyDraftUrl);
                        if (isTauriRuntime()) {
                          void setNetworkProxy('manual', proxyDraftUrl).then((st) => {
                            if (st) setProxyStatus(st);
                          });
                        }
                      }
                    }}
                    placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7890"
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:cb-border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setNetworkProxyUrl(proxyDraftUrl);
                      if (isTauriRuntime()) {
                        void setNetworkProxy('manual', proxyDraftUrl).then((st) => {
                          if (st) setProxyStatus(st);
                        });
                      }
                    }}
                    className="cb-btn-secondary px-2.5 py-1 text-xs shrink-0"
                  >
                    应用
                  </button>
                </div>
              )}

              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {networkProxyMode === 'none' && '直连'}
                {networkProxyMode === 'system' && (
                  proxyStatus?.systemProxy
                    ? <>系统代理：<code className="text-slate-200 font-mono">{proxyStatus.systemProxy}</code></>
                    : '未检测到系统代理，当前直连'
                )}
                {networkProxyMode === 'manual' && (
                  proxyStatus?.effectiveProxy
                    ? <>手动代理：<code className="text-slate-200 font-mono">{proxyStatus.effectiveProxy}</code></>
                    : '支持 http / https / socks5'
                )}
              </div>
            </div>
          </section>
          )}
          {/* 模型下载与镜像加速 */}
          <section className="pt-3 border-t border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 cb-text-accent" />
                模型下载与镜像加速
              </div>
              <button
                type="button"
                onClick={() => resetModelMirrorUrls()}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                title="恢复内置默认镜像列表"
              >
                <RotateCcw className="w-3 h-3" />
                重置默认镜像
              </button>
            </div>

            <div className="bg-slate-950/60 p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  ['auto', '智能加速', '自动探测系统代理、直连与镜像列表，失败自动切换'],
                  ['manual', '手动开启', '严格按下方镜像网址顺序加速下载'],
                  ['off', '关闭镜像', '仅直连 GitHub（自动跟随系统代理）'],
                ] as const).map(([val, lbl, tip]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setModelMirrorMode(val)}
                    title={tip}
                    className={`px-2 py-1.5 text-xs text-center transition-colors ${
                      modelMirrorMode === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                  镜像前缀（按优先级）
                </div>
                <div className="space-y-1">
                  {mirrorDrafts.map((url, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 w-4 text-right shrink-0">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        value={url}
                        onChange={(e) => {
                          const next = [...mirrorDrafts];
                          next[idx] = e.target.value;
                          setMirrorDrafts(next);
                        }}
                        onBlur={() => setModelMirrorUrls(mirrorDrafts)}
                        placeholder="https://gh-proxy.com/"
                        className="flex-1 min-w-0 bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:cb-border-accent"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = mirrorDrafts.filter((_, i) => i !== idx);
                          setMirrorDrafts(next);
                          setModelMirrorUrls(next);
                        }}
                        className="cb-btn-ghost p-1 text-slate-400 hover:cb-text-danger shrink-0"
                        title="删除该镜像"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newMirrorInput}
                    onChange={(e) => setNewMirrorInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newMirrorInput.trim()) {
                        e.preventDefault();
                        const normalized = newMirrorInput.trim().endsWith('/')
                          ? newMirrorInput.trim()
                          : `${newMirrorInput.trim()}/`;
                        setModelMirrorUrls([...modelMirrorUrls, normalized]);
                        setNewMirrorInput('');
                      }
                    }}
                    placeholder="添加镜像前缀，例如 https://gh-proxy.com/"
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:cb-border-accent"
                  />
                  <button
                    type="button"
                    disabled={!newMirrorInput.trim()}
                    onClick={() => {
                      const raw = newMirrorInput.trim();
                      if (!raw) return;
                      const normalized = raw.endsWith('/') ? raw : `${raw}/`;
                      setModelMirrorUrls([...modelMirrorUrls, normalized]);
                      setNewMirrorInput('');
                    }}
                    className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40 shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    添加
                  </button>
                </div>
              </div>
            </div>
          </section>
                </>
              )}

              {activeTab === 'data' && (
                <>
          {/* 便携模式 */}
          {!isMobile && (
          <section className="space-y-2 text-xs">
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
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};