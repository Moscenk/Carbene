import React, { useEffect, useRef, useState } from 'react';
import { Database, Globe, LayoutGrid, Palette, Settings, SlidersHorizontal, X, Zap } from 'lucide-react';
import { SETTINGS_SEARCH_INDEX, type SettingsTabId } from './settings/SettingsWidgets';
import { AppearanceTab } from './settings/AppearanceTab';
import { CanvasTab } from './settings/CanvasTab';
import { ExportTab } from './settings/ExportTab';
import { ComputeTab } from './settings/ComputeTab';
import { NetworkTab } from './settings/NetworkTab';
import { SystemTab } from './settings/SystemTab';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { isMobileRuntime } from '../services/runtimeEdition';
import { getAutostartEnabled, listenUpdateProgress, type UpdateProgressPayload } from '../services/desktopSystem';
import { checkAppUpdate, downloadAndApplyUpdate, forceCloseMainWindow, getNetworkProxy, isTauriRuntime, saveTextFile, type AppUpdateInfo, type NetworkProxyStatus } from '../kernel/kernelBridge';
import { exportThemeJson, parseImportedThemeJson, resolveSemanticArrowsAndStates, resolveSemanticNodeBorders, resolveTheme } from '../theme/themes';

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
  const [superatomSearch, setSuperatomSearch] = useState('');
  const [showAdvancedSuperatoms, setShowAdvancedSuperatoms] = useState(false);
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
        nodeBorderSolvent: activeNodeBorders.solvent,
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


  const settingsCtx = {
    activatePortableMode,
    activeArrowStates,
    activeNodeBorders,
    activeTheme,
    applyImportedCustomTheme,
    applyingUpdate,
    aromaticityDisplayStyle,
    autoCheckUpdate,
    autoComputeDeltaG,
    autoLayoutSpacing,
    autosaveIntervalSec,
    autosaveMaxCount,
    autostartEnabled,
    bondStrokeWidth,
    cardFormulaMode,
    cardShowHillFormula,
    cardShowMw,
    checkingUpdate,
    clearAllFavorites,
    clearLocalComputeCache,
    closeBehavior,
    computeCacheStats,
    computeHardwareInfo,
    computeSettings,
    configNotice,
    confirmClearFavs,
    customColors,
    defaultExportBg,
    defaultExportDpi,
    defaultJournalPreset,
    defaultReactionSolvent,
    defaultReactionTempC,
    enabledSuperatoms,
    exportFavoritesJson,
    exportUserConfigJson,
    favImportInputRef,
    favoriteCount,
    finishBackgroundTask,
    handleApplyUpdate,
    handleCheckUpdate,
    handleExportConfig,
    handleExportFavorites,
    handleExportTheme,
    handleImportConfigFile,
    handleImportFavoritesFile,
    handleImportThemeFile,
    importFavoritesJson,
    importInputRef,
    importThemeInputRef,
    importUserConfigJson,
    isEn,
    isMobile,
    isomerBatchSize,
    minimizeToTray,
    mirrorDrafts,
    modelMirrorMode,
    modelMirrorUrls,
    nameDisplayLocale,
    networkProxyMode,
    networkProxyUrl,
    newMirrorInput,
    polymerDegreeSymbol,
    polymerOligomerUnits,
    portableInfo,
    proxyDraftUrl,
    proxyStatus,
    refreshComputeMeta,
    rememberLastDisplay,
    rememberLastWidgets,
    renderStyle3D,
    resetAllSettings,
    resetEnabledSuperatoms,
    resetModelMirrorUrls,
    resetScale,
    resetWorkspaceLayout,
    runtimePlatform,
    setApplyingUpdate,
    setAromaticityDisplayStyle,
    setAutoCheckUpdate,
    setAutoComputeDeltaG,
    setAutoLayoutSpacing,
    setAutosaveIntervalSec,
    setAutosaveMaxCount,
    setAutostartState,
    setBondStrokeWidth,
    setCardFormulaMode,
    setCardShowHillFormula,
    setCardShowMw,
    setCheckingUpdate,
    setCloseBehavior,
    setConfigNotice,
    setConfirmClearFavs,
    setDefaultExportBg,
    setDefaultExportDpi,
    setDefaultJournalPreset,
    setDefaultReactionSolvent,
    setDefaultReactionTempC,
    setEnabledSuperatoms,
    setIsomerBatchSize,
    setMinimizeToTray,
    setMirrorDrafts,
    setModelMirrorMode,
    setModelMirrorUrls,
    setNameDisplayLocale,
    setNetworkProxyMode,
    setNetworkProxyUrl,
    setNewMirrorInput,
    setPolymerDegreeSymbol,
    setPolymerOligomerUnits,
    setProxyDraftUrl,
    setProxyStatus,
    setRememberLastDisplay,
    setRememberLastWidgets,
    setRenderStyle3D,
    setShowAdvancedSuperatoms,
    setShowCanvasDotGrid,
    setStartupLayoutPref,
    setStatusLightDurationSec,
    setStyleTone,
    setSuperatomSearch,
    setTextScale,
    setThemeNotice,
    setThemePreset,
    setUiScale,
    setUndoLimit,
    setUnitAmount,
    setUnitEnergy,
    setUnitMass,
    setUnitPressure,
    setUnitTemp,
    setUpdateInfo,
    setUpdateNotice,
    setUpdateProgress,
    setViewer3dLowPower,
    setViewportLayoutMode,
    showAdvancedSuperatoms,
    showCanvasDotGrid,
    startBackgroundTask,
    startupLayoutPref,
    statusLightDurationSec,
    styleTone,
    superatomSearch,
    textScale,
    themeId,
    themeNotice,
    toggleSuperatomAbbr,
    uiScale,
    undoLimit,
    unitAmount,
    unitEnergy,
    unitMass,
    unitPressure,
    unitTemp,
    updateComputeSettings,
    updateCustomColor,
    updateInfo,
    updateNotice,
    updateProgress,
    viewer3dLowPower,
    viewportLayoutMode,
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
              v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.5'}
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
              {activeTab === 'appearance' && <AppearanceTab ctx={settingsCtx} />}
              {activeTab === 'canvas' && <CanvasTab ctx={settingsCtx} />}
              {activeTab === 'units' && <ExportTab ctx={settingsCtx} />}
              {activeTab === 'compute' && <ComputeTab ctx={settingsCtx} />}
              {activeTab === 'network' && <NetworkTab ctx={settingsCtx} />}
              {activeTab === 'data' && <SystemTab ctx={settingsCtx} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
