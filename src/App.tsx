import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Columns3, Copy, Cpu, Download, FolderOpen, Maximize2, PanelRight, Plus, X } from 'lucide-react';
import { InfiniteCanvas } from './canvas/InfiniteCanvas';
import { StoichBar } from './canvas/StoichBar';
import { Editor2DCanvas } from './editor2d/Editor2DCanvas';
import { DockSlotContainer } from './ui/DockSlotContainer';
import { FloatingWidgetsHost } from './ui/FloatingWidgetsHost';
import { setWidgetPortalHost } from './ui/widgetPortalHost';
import { DEFAULT_SLOT_DOCKED_SIZE, SLOT_SIZE_LIMITS, getInSlotTabs, type WorkspaceWidgetId } from './store/workspaceLayout';
import {
  clearCrashAutosave,
  forceCloseMainWindow,
  isReactionModelReady,
  isTauriRuntime,
  loadCrashAutosave,
  readChemFileByPath,
  saveCrashAutosave,
  takeLaunchChemFile,
} from './kernel/kernelBridge';
import { computeSummary } from './kernel/localKernel';
import { ensureExtendedReactionKbLoaded } from './kernel/reactionKnowledgeBase';
import { ensureExtendedSubstancesLoaded } from './kernel/substanceEncyclopedia';
import { ensureExtendedTemplatesLoaded } from './kernel/templateLibrary';
import { useWorkspaceStore } from './store/useWorkspaceStore';
import { useEnglishDomMirror, useUiLocale } from './i18n/ui';
import { hydrateUserOverridesFromBackend } from './kernel/userOverrides';
import { CommandPalette } from './ui/CommandPalette';
import { ScratchpadModal } from './ui/ScratchpadModal';
import { TopToolbar } from './ui/TopToolbar';
import { hasDomModalOverlay, hasOpenGlobalModal, isEditableTarget } from './ui/layerFocus';

// 按需懒加载重型抽屉与弹窗（显著缩小首屏 JS 体积）
const Editor3DBuilder = lazy(() =>
  import('./editor2d/Editor3DBuilder').then((m) => ({ default: m.Editor3DBuilder }))
);
const MolecularInspectorDrawer = lazy(() =>
  import('./ui/MolecularInspectorDrawer').then((m) => ({ default: m.MolecularInspectorDrawer }))
);
const BatchSdfModal = lazy(() =>
  import('./ui/BatchSdfDrawer').then((m) => ({ default: m.BatchSdfModal }))
);
const CopilotDrawer = lazy(() =>
  import('./ui/CopilotDrawer').then((m) => ({ default: m.CopilotDrawer }))
);
const TaskInteractionPanel = lazy(() =>
  import('./ui/TaskInteractionPanel').then((m) => ({ default: m.TaskInteractionPanel }))
);
const GeometryDataPanel = lazy(() =>
  import('./ui/GeometryDataPanel').then((m) => ({ default: m.GeometryDataPanel }))
);
const ExportEnginesModal = lazy(() =>
  import('./ui/ExportEnginesModal').then((m) => ({ default: m.ExportEnginesModal }))
);
const LocalEnginesModal = lazy(() =>
  import('./ui/LocalEnginesModal').then((m) => ({ default: m.LocalEnginesModal }))
);
const PeriodicTableModal = lazy(() =>
  import('./ui/PeriodicTableModal').then((m) => ({ default: m.PeriodicTableModal }))
);
const QuantumLabModal = lazy(() =>
  import('./ui/QuantumLabModal').then((m) => ({ default: m.QuantumLabModal }))
);
const ReactionPredictModal = lazy(() =>
  import('./ui/ReactionPredictModal').then((m) => ({ default: m.ReactionPredictModal }))
);
const SandboxLabModal = lazy(() =>
  import('./ui/SandboxLabModal').then((m) => ({ default: m.SandboxLabModal }))
);
const EncyclopediaModal = lazy(() =>
  import('./ui/EncyclopediaModal').then((m) => ({ default: m.EncyclopediaModal }))
);
const OcsrModal = lazy(() =>
  import('./ui/OcsrModal').then((m) => ({ default: m.OcsrModal }))
);
const RetrosynthesisModal = lazy(() =>
  import('./ui/RetrosynthesisModal').then((m) => ({ default: m.RetrosynthesisModal }))
);
const AdcrModal = lazy(() =>
  import('./ui/AdcrModal').then((m) => ({ default: m.AdcrModal }))
);
const ThemeModal = lazy(() =>
  import('./ui/ThemeModal').then((m) => ({ default: m.ThemeModal }))
);
const PhaseDiagramModal = lazy(() =>
  import('./ui/PhaseDiagramModal').then((m) => ({ default: m.PhaseDiagramModal }))
);
const MacroLabModal = lazy(() =>
  import('./ui/MacroLabModal').then((m) => ({ default: m.MacroLabModal }))
);
const CrystalLabModal = lazy(() =>
  import('./ui/CrystalLabModal').then((m) => ({ default: m.CrystalLabModal }))
);
const IsomerExplorerModal = lazy(() =>
  import('./ui/IsomerExplorerModal').then((m) => ({ default: m.IsomerExplorerModal }))
);
const LabWorkbenchModal = lazy(() =>
  import('./ui/LabWorkbenchModal').then((m) => ({ default: m.LabWorkbenchModal }))
);
const NuclearChemModal = lazy(() =>
  import('./ui/NuclearChemModal').then((m) => ({ default: m.NuclearChemModal }))
);

export const App: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const uiLocale = useUiLocale();
  useEnglishDomMirror(uiLocale);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const layoutMode = useWorkspaceStore((s) => s.layoutMode);
  const workspaceLayout = useWorkspaceStore((s) => s.workspaceLayout);
  const setLayoutMode = useWorkspaceStore((s) => s.setLayoutMode);
  const showExportModal = useWorkspaceStore((s) => s.showExportModal);
  const showEnginesModal = useWorkspaceStore((s) => s.showEnginesModal);
  const showPredictModal = useWorkspaceStore((s) => s.showPredictModal);
  const showSandboxModal = useWorkspaceStore((s) => s.showSandboxModal);
  const showQuantumModal = useWorkspaceStore((s) => s.showQuantumModal);
  const showPeriodicModal = useWorkspaceStore((s) => s.showPeriodicModal);
  const showThemeModal = useWorkspaceStore((s) => s.showThemeModal);
  const showEncyclopediaModal = useWorkspaceStore((s) => s.showEncyclopediaModal);
  const showOcsrModal = useWorkspaceStore((s) => s.showOcsrModal);
  const showRetroModal = useWorkspaceStore((s) => s.showRetroModal);
  const showAdcrModal = useWorkspaceStore((s) => s.showAdcrModal);
  const showBatchDrawer = useWorkspaceStore((s) => s.showBatchDrawer);
  const showPhaseModal = useWorkspaceStore((s) => s.showPhaseModal);
  const showMacroLabModal = useWorkspaceStore((s) => s.showMacroLabModal);
  const showCrystalModal = useWorkspaceStore((s) => s.showCrystalModal);
  const showIsomerModal = useWorkspaceStore((s) => s.showIsomerModal);
  const showWorkbenchModal = useWorkspaceStore((s) => s.showWorkbenchModal);
  const showNuclearModal = useWorkspaceStore((s) => s.showNuclearModal);
  const statusMessage = useWorkspaceStore((s) => s.statusMessage);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const graphEditModelStatus = useWorkspaceStore((s) => s.graphEditModelStatus);
  const onnxSuiteStatus = useWorkspaceStore((s) => s.onnxSuiteStatus);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const refreshActive3D = useWorkspaceStore((s) => s.refreshActive3D);
  const refreshReactionModelStatus = useWorkspaceStore((s) => s.refreshReactionModelStatus);
  const refreshCapabilities = useWorkspaceStore((s) => s.refreshCapabilities);
  const hydratePersistedConfig = useWorkspaceStore((s) => s.hydratePersistedConfig);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const switchTab = useWorkspaceStore((s) => s.switchTab);
  const newTab = useWorkspaceStore((s) => s.newTab);
  const editorViewMode = useWorkspaceStore((s) => s.editorViewMode);
  const projectName = useWorkspaceStore((s) => s.projectName);
  const setProjectName = useWorkspaceStore((s) => s.setProjectName);
  const [editingProjectName, setEditingProjectName] = useState(false);
  const [projectNameDraft, setProjectNameDraft] = useState('');
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const closeOtherTabs = useWorkspaceStore((s) => s.closeOtherTabs);
  const renameTab = useWorkspaceStore((s) => s.renameTab);
  const duplicateTab = useWorkspaceStore((s) => s.duplicateTab);
  const reorderTabs = useWorkspaceStore((s) => s.reorderTabs);
  const clearCanvas = useWorkspaceStore((s) => s.clearCanvas);
  const locale = useWorkspaceStore((s) => s.locale);
  const viewportLayoutMode = useWorkspaceStore((s) => s.viewportLayoutMode);

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabTitle, setEditingTabTitle] = useState('');
  const [dragTabIdx, setDragTabIdx] = useState<number | null>(null);
  const [tabCtxMenu, setTabCtxMenu] = useState<{ x: number; y: number; tabId: string } | null>(null);
  const [closePromptQueue, setClosePromptQueue] = useState<Array<{ id: string; title: string }> | null>(null);
  const [closePromptMode, setClosePromptMode] = useState<'app' | 'tab'>('app');
  const [closePromptIdx, setClosePromptIdx] = useState(0);
  const [closeBusy, setCloseBusy] = useState(false);
  const closePromptOpenRef = useRef(false);
  useEffect(() => {
    closePromptOpenRef.current = Boolean(closePromptQueue);
  }, [closePromptQueue]);

  const refocusWindowIfTauri = () => {
    if (!isTauriRuntime()) return;
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setFocus())
      .catch(() => {});
  };

  const requestCloseTab = (tabId: string) => {
    const st = useWorkspaceStore.getState();
    const target = st.tabs.find((t) => t.id === tabId);
    if (!target) return;
    const targetDoc = target.id === st.activeTabId ? st.doc : target.doc;
    if (!targetDoc || targetDoc.nodes.length === 0) {
      closeTab(tabId);
      return;
    }
    const title = (target.id === st.activeTabId ? st.doc.title : target.title) || '未命名画布';
    setClosePromptMode('tab');
    setClosePromptQueue([{ id: target.id, title }]);
    setClosePromptIdx(0);
  };

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
  const summary = activeNode ? computeSummary(activeNode.graph) : null;

  const setReactionHostRef = useCallback((el: HTMLDivElement | null) => {
    setWidgetPortalHost('reaction', el);
  }, []);

  const renderWorkspaceWidget = useCallback(
    (widgetId: WorkspaceWidgetId) => {
      switch (widgetId) {
        case 'reaction':
          return editingNodeId ? (
            <div className="flex-1 min-h-0 flex items-center justify-center p-4 text-center text-xs text-[var(--cb-ink-muted)] bg-[var(--cb-surface)]">
              返回主画布即可查看反应详情
            </div>
          ) : (
            <div
              ref={setReactionHostRef}
              data-reaction-portal-host="true"
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--cb-surface)]"
            />
          );
        case '3d':
        case 'tools':
        case 'quantum':
        case 'spec':
          return (
            <Suspense fallback={null}>
              <MolecularInspectorDrawer forcedTab={widgetId} embeddedInSlot />
            </Suspense>
          );
        case 'copilot':
          return (
            <Suspense fallback={null}>
              <CopilotDrawer embedded />
            </Suspense>
          );
        case 'scratchpad':
          return <ScratchpadModal embedded />;
        case 'compute_card':
          return (
            <Suspense fallback={null}>
              <TaskInteractionPanel />
            </Suspense>
          );
        case 'geom_data':
          return (
            <Suspense fallback={null}>
              <GeometryDataPanel />
            </Suspense>
          );
        case 'stoich':
          return <StoichBar embedded />;
      }
    },
    [editingNodeId, setReactionHostRef]
  );

  // Web Demo 与 Android APK 协同的竖屏/横屏自动识别 + 手动切换
  useEffect(() => {
    const syncLayoutAttr = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const autoPortrait = w < 768 || (w <= 1024 && h > w);
      const effective: 'portrait' | 'landscape' =
        viewportLayoutMode === 'portrait'
          ? 'portrait'
          : viewportLayoutMode === 'landscape'
            ? 'landscape'
            : autoPortrait
              ? 'portrait'
              : 'landscape';
      document.documentElement.dataset.cbLayout = effective;
      const isMobileLandscape = effective === 'landscape' && w <= 1024 && h <= 560;
      document.documentElement.dataset.cbMobileLandscape = isMobileLandscape ? 'true' : 'false';
    };
    syncLayoutAttr();
    window.addEventListener('resize', syncLayoutAttr);
    window.addEventListener('orientationchange', syncLayoutAttr);
    return () => {
      window.removeEventListener('resize', syncLayoutAttr);
      window.removeEventListener('orientationchange', syncLayoutAttr);
    };
  }, [viewportLayoutMode]);

  useEffect(() => {
    void Promise.all([
      ensureExtendedSubstancesLoaded(),
      ensureExtendedTemplatesLoaded(),
      ensureExtendedReactionKbLoaded(),
    ]);
    void hydratePersistedConfig().then(async () => {
      void refreshCapabilities();
      void hydrateUserOverridesFromBackend();
      // 检查是否存在上次意外崩溃留下的自动保存快照
      try {
        const recovered = await loadCrashAutosave();
        if (recovered) {
          useWorkspaceStore.getState().restoreCrashAutosaveSnapshot(recovered);
          await clearCrashAutosave();
        }
      } catch {
        // ignore recovery failure
      }
      // 若开启了启动时自动检查更新，静默探测一次新版本（含同版本新构建推送）并在顶栏状态灯提醒
      if (isTauriRuntime()) {
        import('./services/desktopSystem')
          .then(({ setMinimizeToTrayNative, listenTrayCheckUpdate }) => {
            void setMinimizeToTrayNative(useWorkspaceStore.getState().minimizeToTray);
            void listenTrayCheckUpdate(() => {
              useWorkspaceStore.getState().setShowThemeModal(true);
              import('./kernel/kernelBridge')
                .then(({ checkAppUpdate }) => checkAppUpdate())
                .then((info) => {
                  const st = useWorkspaceStore.getState();
                  if (info.hasUpdate) {
                    const msg =
                      info.updateReason === 'newer_build'
                        ? `发现 v${info.latestVersion} 新构建推送（可在设置中一键更新）`
                        : `发现新版本 v${info.latestVersion}（可在设置中一键更新）`;
                    st.flashStatusLight('warning', msg);
                  } else {
                    st.flashStatusLight('success', `当前已是最新构建 v${info.currentVersion}`);
                  }
                })
                .catch(() => {});
            });
          })
          .catch(() => {});
      }
      if (useWorkspaceStore.getState().autoCheckUpdate) {
        import('./kernel/kernelBridge')
          .then(({ checkAppUpdate }) => checkAppUpdate())
          .then((info) => {
            if (info.hasUpdate) {
              const msg =
                info.updateReason === 'newer_build'
                  ? `发现 v${info.latestVersion} 新构建推送（可在设置中一键更新）`
                  : `发现新版本 v${info.latestVersion}（可在设置中一键更新）`;
              useWorkspaceStore.getState().flashStatusLight('warning', msg);
            }
          })
          .catch(() => {});
      }
      // 每次重启强制重载每个物质结构与 3D 构象，杜绝旧缓存遗留（如缺 H 等）
      await useWorkspaceStore.getState().reloadAllSubstancesOnStartup();
      // 若通过双击 .r2c 或命令行参数启动，自动导入目标工程文件
      const launchPayload = await takeLaunchChemFile();
      if (launchPayload && launchPayload.textContent) {
        await useWorkspaceStore
          .getState()
          .importRawFile(
            launchPayload.fileName,
            launchPayload.extension,
            launchPayload.textContent,
            undefined,
            launchPayload.filePath
          );
      }
      // 监听单实例转发的双击打开文件事件
      if (isTauriRuntime()) {
        import('@tauri-apps/api/event')
          .then(({ listen }) =>
            listen<string>('carbene://open-file', async (ev) => {
              const fp = ev.payload;
              if (!fp) return;
              const opened = await readChemFileByPath(fp);
              if (opened && opened.textContent) {
                await useWorkspaceStore
                  .getState()
                  .importRawFile(opened.fileName, opened.extension, opened.textContent, undefined, opened.filePath);
              }
            })
          )
          .catch(() => {});

        // 监听 Tauri 原生文件拖拽事件以保留真实 filePath（避免 HTML5 drop 丢失原路径）
        import('@tauri-apps/api/webview')
          .then(async ({ getCurrentWebview }) => {
            await getCurrentWebview().onDragDropEvent(async (event) => {
              const payload = event.payload;
              if (payload.type === 'enter' || payload.type === 'over') {
                setIsDraggingFile(true);
              } else if (payload.type === 'leave') {
                setIsDraggingFile(false);
              } else if (payload.type === 'drop') {
                setIsDraggingFile(false);
                for (const fp of payload.paths ?? []) {
                  const ext = fp.split('.').pop()?.toLowerCase() ?? '';
                  if (ext === 'r2c' || ext === 'chemdoc' || ext === 'mol' || ext === 'sdf' || ext === 'sd' || ext === 'svg') {
                    const opened = await readChemFileByPath(fp);
                    if (opened && opened.textContent) {
                      await useWorkspaceStore
                        .getState()
                        .importRawFile(opened.fileName, opened.extension, opened.textContent, undefined, opened.filePath);
                    }
                  }
                }
              }
            });
          })
          .catch(() => {});
      }
      // T5 模型状态只在打开引擎面板时才会刷新；启动时主动探测一次，
      // 否则 reactionModelStatus 一直是 null，UI 判定「未就绪」，用户每次
      // 启动都要手动点一下开关/下载。
      void refreshReactionModelStatus();
    });
  }, [hydratePersistedConfig, refreshCapabilities, refreshActive3D, refreshReactionModelStatus]);

  // 定时将当前全部画布自动保存到数据目录（<data_root>/autosave/session_recovery.json），防意外崩溃丢稿
  const autosaveIntervalSec = useWorkspaceStore((s) => s.autosaveIntervalSec);
  const autosaveMaxCount = useWorkspaceStore((s) => s.autosaveMaxCount);
  useEffect(() => {
    if (autosaveIntervalSec <= 0) return;
    const persistRecovery = () => {
      const st = useWorkspaceStore.getState();
      const snapshot = {
        savedAt: Date.now(),
        activeTabId: st.activeTabId,
        tabs: st.tabs.map((t) =>
          t.id === st.activeTabId
            ? { ...t, title: st.doc.title || t.title, doc: st.doc, activeNodeId: st.activeNodeId }
            : t
        ),
      };
      void saveCrashAutosave(JSON.stringify(snapshot), st.autosaveMaxCount).catch(() => {});
    };
    const timer = window.setInterval(persistRecovery, Math.max(5, autosaveIntervalSec) * 1000);
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') persistRecovery();
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [autosaveIntervalSec, autosaveMaxCount]);

  // 关闭软件时拦截窗口关闭事件，逐个画布弹出「保存 / 不保存 / 取消」并附带「保存所有 / 不保存所有」
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    void import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        unlisten = await win.onCloseRequested((event) => {
          event.preventDefault();
          if (closePromptOpenRef.current) {
            refocusWindowIfTauri();
            return;
          }
          const st = useWorkspaceStore.getState();
          if (st.closeBehavior === 'autosave_exit') {
            const snapshot = {
              savedAt: Date.now(),
              activeTabId: st.activeTabId,
              tabs: st.tabs.map((t) =>
                t.id === st.activeTabId
                  ? { ...t, title: st.doc.title || t.title, doc: st.doc, activeNodeId: st.activeNodeId }
                  : t
              ),
            };
            void saveCrashAutosave(JSON.stringify(snapshot), st.autosaveMaxCount)
              .catch(() => {})
              .finally(() => {
                void forceCloseMainWindow();
              });
            return;
          }
          const queue = st.tabs.map((t) => ({
            id: t.id,
            title: (t.id === st.activeTabId ? st.doc.title : t.title) || '未命名画布',
          }));
          if (queue.length === 0) {
            void forceCloseMainWindow();
            return;
          }
          setClosePromptMode('app');
          setClosePromptQueue(queue);
          setClosePromptIdx(0);
        });
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handleClosePromptDecision = async (
    action: 'save' | 'save_as' | 'discard' | 'cancel' | 'save_all' | 'discard_all'
  ) => {
    if (!closePromptQueue || closeBusy) return;
    if (action === 'cancel') {
      setClosePromptQueue(null);
      setClosePromptIdx(0);
      return;
    }
    setCloseBusy(true);
    try {
      const st = useWorkspaceStore.getState();
      if (action === 'save_all') {
        for (let i = closePromptIdx; i < closePromptQueue.length; i++) {
          const item = closePromptQueue[i];
          let ok = false;
          try {
            ok = await st.saveTabById(item.id);
          } catch {
            ok = false;
          }
          if (!ok) {
            setClosePromptIdx(i);
            refocusWindowIfTauri();
            return;
          }
        }
        await clearCrashAutosave();
        await forceCloseMainWindow();
        return;
      }
      if (action === 'discard_all') {
        await clearCrashAutosave();
        await forceCloseMainWindow();
        return;
      }
      const curItem = closePromptQueue[closePromptIdx];
      if ((action === 'save' || action === 'save_as') && curItem) {
        let ok = false;
        try {
          ok = await st.saveTabById(curItem.id, { forceSaveAs: action === 'save_as' });
        } catch {
          ok = false;
        }
        if (!ok) {
          refocusWindowIfTauri();
          return;
        }
      }
      if (closePromptMode === 'tab') {
        if (curItem) st.closeTab(curItem.id);
        setClosePromptQueue(null);
        setClosePromptIdx(0);
        return;
      }
      const nextIdx = closePromptIdx + 1;
      if (nextIdx >= closePromptQueue.length) {
        await clearCrashAutosave();
        await forceCloseMainWindow();
      } else {
        setClosePromptIdx(nextIdx);
      }
    } finally {
      setCloseBusy(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTabCtxMenu(null);
        setEditingTabId(null);
        if (closePromptQueue && !closeBusy) {
          void handleClosePromptDecision('cancel');
          return;
        }
        const st = useWorkspaceStore.getState();
        if (st.showQuickAddModal) {
          st.setShowQuickAddModal(false);
          return;
        }
        if (st.commandPaletteOpen) {
          st.setCommandPaletteOpen(false);
          return;
        }
        if (st.showExportModal) { st.setShowExportModal(false); return; }
        if (st.showEnginesModal) { st.setShowEnginesModal(false); return; }
        if (st.showRetroModal) { st.setShowRetroModal(false); return; }
        if (st.showAdcrModal) { st.setShowAdcrModal(false); return; }
        if (st.showPredictModal) { st.setShowPredictModal(false); return; }
        if (st.showSandboxModal) { st.setShowSandboxModal(false); return; }
        if (st.showQuantumModal) { st.setShowQuantumModal(false); return; }
        if (st.showPeriodicModal) { st.setShowPeriodicModal(false); return; }
        if (st.showEncyclopediaModal) { st.setShowEncyclopediaModal(false); return; }
        if (st.showOcsrModal) { st.setShowOcsrModal(false); return; }
        if (st.showThemeModal) { st.setShowThemeModal(false); return; }
        if (st.showPhaseModal) { st.setShowPhaseModal(false); return; }
        if (st.showMacroLabModal) { st.setShowMacroLabModal(false); return; }
        if (st.showCrystalModal) { st.setShowCrystalModal(false); return; }
        if (st.showIsomerModal) { st.setShowIsomerModal(false); return; }
        if (st.showWorkbenchModal) { st.setShowWorkbenchModal(false); return; }
        if (st.showNuclearModal) { st.setShowNuclearModal(false); return; }
        if (st.showBatchDrawer) { st.toggleBatchDrawer(); return; }
        return;
      }
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) {
        return;
      }
      // 任意模态弹窗开启时，禁止全局快捷键穿透到底层画布 / 标签页
      if (hasOpenGlobalModal(useWorkspaceStore.getState()) || hasDomModalOverlay()) {
        return;
      }
      // 浏览器式多标签页快捷键：Alt+N / Ctrl+Shift+T / 桌面 Ctrl+T 新建；Alt+W / 桌面 Ctrl+W 关闭；Alt+1..9 直达；Alt+←/→ 或 Ctrl+Tab 切换
      if (
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') ||
        (e.altKey && e.key.toLowerCase() === 'n') ||
        (isTauriRuntime() && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 't')
      ) {
        e.preventDefault();
        newTab();
        return;
      }
      if (
        (e.altKey && e.key.toLowerCase() === 'w') ||
        (isTauriRuntime() && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w')
      ) {
        e.preventDefault();
        requestCloseTab(useWorkspaceStore.getState().activeTabId);
        return;
      }
      if (
        (e.ctrlKey && e.key === 'Tab') ||
        (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft'))
      ) {
        e.preventDefault();
        const st = useWorkspaceStore.getState();
        if (st.tabs.length > 1) {
          const curIdx = st.tabs.findIndex((t) => t.id === st.activeTabId);
          const forward = e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey);
          const nextIdx = (curIdx + (forward ? 1 : -1) + st.tabs.length) % st.tabs.length;
          switchTab(st.tabs[nextIdx].id);
        }
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key >= '1' && e.key <= '9') {
        const st = useWorkspaceStore.getState();
        const target = st.tabs[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          switchTab(target.id);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (e.altKey) {
          void useWorkspaceStore.getState().saveAllProjects();
        } else if (e.shiftKey) {
          void useWorkspaceStore.getState().saveCurrentProjectAs();
        } else {
          void useWorkspaceStore.getState().saveCurrentProject();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, newTab, closeTab, switchTab]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files = Array.from(e.dataTransfer.files || []);
    for (const file of files) {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (ext === 'cube' || ext === 'cub') {
        const text = await file.text();
        useWorkspaceStore.getState().setCustomCubeData({ name: file.name, content: text });
        useWorkspaceStore.getState().setInspectorTab('3d');
      } else if (ext === 'cif') {
        const text = await file.text();
        const st = useWorkspaceStore.getState();
        st.setPendingCifImport({ name: file.name, content: text });
        st.setShowCrystalModal(true);
      } else if (ext === 'jdx' || ext === 'dx') {
        const text = await file.text();
        const st = useWorkspaceStore.getState();
        st.setPendingExpSpecImport({ name: file.name, content: text });
        if (!st.show3DDrawer) st.toggle3DDrawer();
        st.setInspectorTab('spec');
      } else if (ext === 'png') {
        const buf = new Uint8Array(await file.arrayBuffer());
        await importRawFile(file.name, ext, null, buf);
      } else {
        const text = await file.text();
        await importRawFile(file.name, ext, text);
      }
    }
  };

  return (
    <div
      className="h-full w-full flex flex-col bg-slate-950 text-slate-100 overflow-hidden relative select-text"
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target?.isContentEditable
        ) {
          return;
        }
        const selectedText = window.getSelection()?.toString().trim() ?? '';
        if (selectedText.length > 0) return;
        e.preventDefault();
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
    >
      {/* 全局 Lucide 图标 135deg 线性渐变定义（userSpaceOnUse 0..24 规避零高度水平/垂直线段消失） */}
      <svg
        aria-hidden="true"
        width="0"
        height="0"
        style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', pointerEvents: 'none' }}
      >
        <defs>
          <linearGradient id="cb-ig-ink" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" style={{ stopColor: 'color-mix(in srgb, var(--cb-ink) 74%, var(--cb-surface))' }} />
            <stop offset="52%" style={{ stopColor: 'var(--cb-ink)' }} />
            <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--cb-ink) 84%, #000000)' }} />
          </linearGradient>
          <linearGradient id="cb-ig-muted" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" style={{ stopColor: 'color-mix(in srgb, var(--cb-ink-muted) 78%, var(--cb-surface))' }} />
            <stop offset="52%" style={{ stopColor: 'var(--cb-ink-muted)' }} />
            <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--cb-ink-muted) 78%, var(--cb-ink))' }} />
          </linearGradient>
          <linearGradient id="cb-ig-white" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" style={{ stopColor: '#ffffff' }} />
            <stop offset="55%" style={{ stopColor: 'rgba(255, 255, 255, 0.94)' }} />
            <stop offset="100%" style={{ stopColor: 'rgba(226, 232, 240, 0.80)' }} />
          </linearGradient>
          <linearGradient id="cb-ig-accent" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" style={{ stopColor: 'color-mix(in srgb, var(--cb-accent) 74%, #ffffff)' }} />
            <stop offset="52%" style={{ stopColor: 'var(--cb-accent)' }} />
            <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--cb-accent) 78%, #000000)' }} />
          </linearGradient>
          <linearGradient id="cb-ig-red" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" style={{ stopColor: 'color-mix(in srgb, var(--cb-bauhaus-red) 74%, #ffffff)' }} />
            <stop offset="52%" style={{ stopColor: 'var(--cb-bauhaus-red)' }} />
            <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--cb-bauhaus-red) 78%, #000000)' }} />
          </linearGradient>
          <linearGradient id="cb-ig-success" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" style={{ stopColor: 'color-mix(in srgb, var(--cb-sem-thermo) 74%, #ffffff)' }} />
            <stop offset="52%" style={{ stopColor: 'var(--cb-sem-thermo)' }} />
            <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--cb-sem-thermo) 78%, #000000)' }} />
          </linearGradient>
          <linearGradient id="cb-ig-warn" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" style={{ stopColor: 'color-mix(in srgb, var(--cb-sem-macro) 74%, #ffffff)' }} />
            <stop offset="52%" style={{ stopColor: 'var(--cb-sem-macro)' }} />
            <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--cb-sem-macro) 78%, #000000)' }} />
          </linearGradient>
          <linearGradient id="cb-ig-kinetics" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" style={{ stopColor: 'color-mix(in srgb, var(--cb-sem-kinetics) 74%, #ffffff)' }} />
            <stop offset="52%" style={{ stopColor: 'var(--cb-sem-kinetics)' }} />
            <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--cb-sem-kinetics) 78%, #000000)' }} />
          </linearGradient>
        </defs>
      </svg>

      <div data-layer="toolbar">
        <TopToolbar />
      </div>

      {/* 浏览器式多文档标签栏（支持双击改名、拖拽排序、中键关闭、右键菜单、一键模板新建） */}
      <div
        data-layer="toolbar"
        className="h-9 shrink-0 bg-slate-950/90 border-b border-slate-800 px-3 flex items-end gap-1 select-none relative"
        onClick={() => {
          if (tabCtxMenu) setTabCtxMenu(null);
        }}
      >
        <div className="flex items-end gap-0 overflow-x-auto no-scrollbar flex-1 min-w-0 pt-1">
          {/* 左侧项目标识（双击重命名） */}
          <div className="flex items-center pr-2 mr-1.5 pb-1.5 border-r border-slate-700/60 shrink-0">
            {editingProjectName ? (
              <input
                autoFocus
                value={projectNameDraft}
                onChange={(e) => setProjectNameDraft(e.target.value)}
                onBlur={() => {
                  setProjectName(projectNameDraft);
                  setEditingProjectName(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setProjectName(projectNameDraft);
                    setEditingProjectName(false);
                  } else if (e.key === 'Escape') {
                    setEditingProjectName(false);
                  }
                }}
                className="w-28 px-1.5 py-0.5 rounded bg-slate-950 border cb-border-accent-soft text-slate-100 text-[11px] focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onDoubleClick={() => {
                  setProjectNameDraft(projectName);
                  setEditingProjectName(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-slate-400 hover:cb-text-accent hover:bg-slate-800/60 transition-colors max-w-[132px]"
                title={`当前项目：${projectName}（双击重命名，含 ${tabs.length} 个画布）`}
              >
                <FolderOpen className="w-3.5 h-3.5 cb-text-accent shrink-0" />
                <span className="truncate">{projectName}</span>
              </button>
            )}
          </div>

          {tabs.map((tab, idx) => {
            const isActive = tab.id === activeTabId;
            const nextIsActive = tabs[idx + 1]?.id === activeTabId;
            const liveDoc = isActive ? doc : tab.doc;
            const displayTitle = liveDoc.title || tab.title;
            const nodeCount = liveDoc.nodes.length;
            const isEditing = editingTabId === tab.id;
            return (
              <div
                key={tab.id}
                draggable={!isEditing}
                onDragStart={(e) => {
                  setDragTabIdx(idx);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (dragTabIdx !== null && dragTabIdx !== idx) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragTabIdx !== null && dragTabIdx !== idx) {
                    reorderTabs(dragTabIdx, idx);
                  }
                  setDragTabIdx(null);
                }}
                onDragEnd={() => setDragTabIdx(null)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    requestCloseTab(tab.id);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setTabCtxMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
                }}
                onClick={() => {
                  if (!isEditing) switchTab(tab.id);
                }}
                className={`group relative inline-flex items-center gap-1.5 h-8 px-3 text-[calc(0.6875rem*var(--cb-text-scale))] transition-all shrink-0 cursor-pointer select-none ${
                  isActive
                    ? 'cb-tab-active rounded-t-lg font-semibold shadow-sm z-10'
                    : 'cb-btn-ghost rounded-t-md font-medium opacity-80 hover:opacity-100'
                }`}
              >
                {/* 浏览器式非激活标签之间的细竖分隔线 */}
                {!isActive && !nextIsActive && idx < tabs.length - 1 && (
                  <span className="pointer-events-none absolute right-0 top-2 bottom-2 w-px bg-slate-600/40" />
                )}
                {isEditing ? (
                  <input
                    autoFocus
                    value={editingTabTitle}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setEditingTabTitle(e.target.value)}
                    onBlur={() => {
                      renameTab(tab.id, editingTabTitle);
                      setEditingTabId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        renameTab(tab.id, editingTabTitle);
                        setEditingTabId(null);
                      } else if (e.key === 'Escape') {
                        setEditingTabId(null);
                      }
                    }}
                    className="w-28 px-1 py-0.5 rounded bg-slate-950 border cb-border-accent-soft text-slate-100 text-[11px] focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      switchTab(tab.id);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingTabId(tab.id);
                      setEditingTabTitle(displayTitle);
                    }}
                    className="truncate max-w-[136px] text-left"
                    title={`${displayTitle}（双击重命名 · 右键更多 · 中键关闭）`}
                  >
                    {displayTitle}
                  </button>
                )}
                <span
                  className={`px-1 py-0 font-mono text-[10px] shrink-0 ${
                    isActive ? 'opacity-80' : 'opacity-65'
                  }`}
                >
                  {nodeCount > 0 ? nodeCount : (locale === 'en' ? 'empty' : '空')}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    requestCloseTab(tab.id);
                  }}
                  aria-label="Close tab"
                  title={tabs.length <= 1 ? (locale === 'en' ? 'Reset to blank canvas' : '关闭并重置为空白画布') : (locale === 'en' ? 'Close tab (Alt+W)' : '关闭标签页 (Alt+W)')}
                  className={`p-0.5 rounded-full hover:cb-bg-danger-soft-hover hover:cb-text-danger transition-opacity ${
                    isActive ? 'opacity-85' : 'opacity-50 group-hover:opacity-100'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          {/* 紧随最后一个标签页的浏览器式「+」新建画布按钮 */}
          <button
            type="button"
            onClick={() => newTab()}
            className="ml-1 mb-1 w-7 h-7 rounded-md cb-btn-ghost inline-flex items-center justify-center shrink-0 hover:bg-slate-800/60"
            title={locale === 'en' ? 'New canvas tab (Alt+N)' : '新建画布标签页 (Alt+N)'}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          {/* 标签栏最右侧：3 个纯图标布局切换按钮（全屏 / 单栏 / 多栏，无文字） */}
          <div className="ml-auto mb-1 pl-2 flex items-center gap-0.5 shrink-0 border-l border-[color:var(--cb-border)]">
            <button
              type="button"
              data-layout-btn="fullscreen"
              onClick={() => setLayoutMode('fullscreen')}
              className={`w-7 h-7 inline-flex items-center justify-center transition-colors ${
                layoutMode === 'fullscreen' ? 'cb-major-active' : 'cb-btn-ghost text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]'
              }`}
              title="全屏画布"
              aria-label="全屏画布"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-layout-btn="single"
              onClick={() => setLayoutMode('single')}
              className={`cb-topbar-hide-mobile w-7 h-7 inline-flex items-center justify-center transition-colors ${
                layoutMode === 'single' ? 'cb-major-active' : 'cb-btn-ghost text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]'
              }`}
              title="单栏布局"
              aria-label="单栏布局"
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-layout-btn="multi"
              onClick={() => setLayoutMode('multi')}
              className={`cb-topbar-hide-mobile w-7 h-7 inline-flex items-center justify-center transition-colors ${
                layoutMode === 'multi' ? 'cb-major-active' : 'cb-btn-ghost text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]'
              }`}
              title="多栏布局"
              aria-label="多栏布局"
            >
              <Columns3 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 标签页右键上下文菜单 */}
        {tabCtxMenu && (
          <div
            style={{ left: tabCtxMenu.x, top: tabCtxMenu.y }}
            onMouseLeave={() => setTabCtxMenu(null)}
            className="cb-bauhaus-card fixed z-50 w-44 bg-slate-900 py-1 text-xs text-slate-200"
          >
            <button
              type="button"
              onClick={() => {
                const t = tabs.find((x) => x.id === tabCtxMenu.tabId);
                setEditingTabId(tabCtxMenu.tabId);
                setEditingTabTitle((tabCtxMenu.tabId === activeTabId ? doc.title : t?.title) || '');
                setTabCtxMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
            >
              重命名画布
            </button>
            <button
              type="button"
              onClick={() => {
                duplicateTab(tabCtxMenu.tabId);
                setTabCtxMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-800 flex items-center gap-1.5"
            >
              <Copy className="w-3 h-3 cb-text-accent" />
              复制此画布到新标签
            </button>
            <button
              type="button"
              onClick={() => {
                newTab();
                setTabCtxMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
            >
              新建空白画布
            </button>
            <button
              type="button"
              onClick={() => {
                switchTab(tabCtxMenu.tabId);
                clearCanvas();
                setTabCtxMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-800 border-t border-slate-800"
            >
              清空当前画布内容
            </button>
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  closeOtherTabs(tabCtxMenu.tabId);
                  setTabCtxMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
              >
                关闭其他标签页
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                requestCloseTab(tabCtxMenu.tabId);
                setTabCtxMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:cb-bg-danger-soft-hover cb-text-danger border-t border-slate-800"
            >
              {tabs.length <= 1 ? '关闭并重置画布' : '关闭此标签页'}
            </button>
          </div>
        )}
      </div>

      {/* 主工作区：左侧 0 停靠栏（永久保留左下 4 按钮位置）+ 底 1 槽位 + 右 1 / 右 2 槽位 */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden relative">
          <div className="flex-1 min-h-0 relative overflow-hidden flex flex-col">
            {editingNodeId ? (
              editorViewMode === '3d' ? (
                <Suspense fallback={null}>
                  <Editor3DBuilder />
                </Suspense>
              ) : (
                <Editor2DCanvas />
              )
            ) : (
              <InfiniteCanvas />
            )}
          </div>

          <DockSlotContainer slot="bottom1" renderWidget={renderWorkspaceWidget} />
        </main>

        {layoutMode === 'single' ? (
          (() => {
            const ws = workspaceLayout;
            const r1Open =
              ws.slots.right1.open &&
              ws.slots.right1.mode === 'docked' &&
              getInSlotTabs(ws, 'right1').length > 0;
            const r2Open =
              ws.slots.right2.open &&
              ws.slots.right2.mode === 'docked' &&
              getInSlotTabs(ws, 'right2').length > 0;
            if (!r1Open && !r2Open) return null;
            const widthSlot: 'right1' | 'right2' = r1Open ? 'right1' : 'right2';
            const widthLimits = SLOT_SIZE_LIMITS[widthSlot];
            const stackW =
              ws.slots[widthSlot].dockedSize ??
              DEFAULT_SLOT_DOCKED_SIZE[widthSlot] ??
              (r1Open ? 351 : 251);
            return (
              <aside
                style={{
                  width: stackW,
                  height: '100%',
                  backgroundColor: 'var(--cb-surface)',
                  borderColor: 'var(--cb-border)',
                }}
                className="cb-dock-side-shell relative shrink-0 flex flex-col border-l overflow-hidden"
              >
                <div
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const startX = e.clientX;
                    const startW = stackW;
                    const onMove = (ev: PointerEvent) => {
                      const maxAllowed = Math.max(
                        widthLimits.min,
                        Math.min(widthLimits.max, window.innerWidth - ws.canvasMinWidthPx)
                      );
                      const next = Math.max(
                        widthLimits.min,
                        Math.min(maxAllowed, Math.round(startW - (ev.clientX - startX)))
                      );
                      useWorkspaceStore.getState().setSlotDockedSize(widthSlot, next);
                    };
                    const onUp = () => {
                      window.removeEventListener('pointermove', onMove);
                      window.removeEventListener('pointerup', onUp);
                    };
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                  }}
                  onDoubleClick={() =>
                    useWorkspaceStore.getState().setSlotDockedSize(widthSlot, DEFAULT_SLOT_DOCKED_SIZE[widthSlot])
                  }
                  title="左右拖动调整单栏宽度 · 双击恢复默认宽度"
                  className="absolute top-0 left-0 bottom-0 w-1.5 z-30 cursor-col-resize hover:cb-bg-accent-soft transition-colors"
                />
                {r1Open && (
                  <DockSlotContainer
                    slot="right1"
                    renderWidget={renderWorkspaceWidget}
                    embeddedInStack
                    stackStyle={
                      r2Open
                        ? { height: `${Math.round((ws.singleRightSplitRatio ?? 0.58) * 100)}%`, flexShrink: 0 }
                        : { flex: 1 }
                    }
                  />
                )}
                {r1Open && r2Open && (
                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const parent = e.currentTarget.parentElement;
                      if (!parent) return;
                      const rect = parent.getBoundingClientRect();
                      const onMove = (ev: PointerEvent) => {
                        const ratio = (ev.clientY - rect.top) / Math.max(1, rect.height);
                        useWorkspaceStore.getState().setSingleRightSplitRatio(ratio);
                      };
                      const onUp = () => {
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                      };
                      window.addEventListener('pointermove', onMove);
                      window.addEventListener('pointerup', onUp);
                    }}
                    title="上下拖动调整扩展信息与辅助工具比例"
                    style={{ backgroundColor: 'var(--cb-border)' }}
                    className="h-1.5 shrink-0 cursor-row-resize hover:cb-bg-accent-solid transition-colors"
                  />
                )}
                {r2Open && (
                  <DockSlotContainer
                    slot="right2"
                    renderWidget={renderWorkspaceWidget}
                    embeddedInStack
                    stackStyle={{ flex: 1 }}
                  />
                )}
              </aside>
            );
          })()
        ) : (
          <>
            <DockSlotContainer slot="right1" renderWidget={renderWorkspaceWidget} />
            <DockSlotContainer slot="right2" renderWidget={renderWorkspaceWidget} />
          </>
        )}
      </div>

      {/* 所有被撕出或处于浮窗态的独立小组件 */}
      <FloatingWidgetsHost renderWidget={renderWorkspaceWidget} />

      {/* 底部精简状态栏（平面色块 + 统一 1px 顶线） */}
      <footer data-layer="toolbar" className="min-h-7 shrink-0 bg-slate-950 border-t border-slate-800 px-3 py-1 flex items-center justify-between gap-3 whitespace-nowrap text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-3 min-w-0 flex-1 overflow-hidden whitespace-nowrap">
          <span className="text-slate-200 font-medium truncate min-w-0 max-w-[220px] shrink">
            {activeNode?.title ?? '空白画布'}
          </span>
          {!summary && (
            <span className="text-slate-500 hidden sm:inline">
              新建分子、搜索导入结构，或加载教学示范画布
            </span>
          )}
          {summary && (
            <>
              <span className="font-mono cb-text-accent shrink-0">{summary.formula}</span>
              <span className="font-mono shrink-0">MW {summary.mol_weight.toFixed(2)}</span>
              <span className="font-mono hidden md:inline shrink-0">
                Exact {summary.exact_mass.toFixed(4)}
              </span>
              <span className="hidden lg:inline shrink-0">
                HBD {summary.hbd_count} / HBA {summary.hba_count}
              </span>
              {(activeNode?.graph.overlays.diagnostics.length ?? 0) > 0 ? (
                <span className="inline-flex items-center gap-1 cb-text-warn shrink-0">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  {(activeNode?.graph.overlays.diagnostics.length ?? 0)} 项化合价/配位提示
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 cb-text-success shrink-0">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  电子守恒校验正常
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0 min-w-0">
          <span className="text-slate-300 whitespace-nowrap" title={statusMessage}>
            {statusMessage}
          </span>
          {isTauriRuntime() ? (() => {
            const totalModels = onnxSuiteStatus?.totalCount ?? 32;
            const installedModels =
              onnxSuiteStatus?.installedCount ??
              ((graphEditModelStatus?.onnxReady ? 1 : 0) + (isReactionModelReady(reactionModelStatus) ? 1 : 0));
            return (
              <button
                type="button"
                onClick={openEnginesModal}
                title="点击管理本机 ONNX 化学模型与计算引擎"
                className="cb-btn-ghost border-0 bg-transparent hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-mono transition-colors shrink-0"
              >
                <Cpu className="w-3 h-3" />
                <span>已安装 {installedModels}/{totalModels} 模型</span>
                {installedModels >= totalModels ? (
                  <span className="cb-text-success font-bold" title="全部 32 模型已就绪">✓</span>
                ) : installedModels >= 16 ? (
                  <span className="cb-text-warn font-bold" title="已达到 Lite/Standard 模型基线，可按需补齐至 32">≈</span>
                ) : (
                  <span className="cb-text-danger font-bold" title="已安装模型少于 Lite 16 基线，点击补齐">✗</span>
                )}
              </button>
            );
          })() : (
            <a
              href="https://github.com/Moscenk/Carbene/releases/latest"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] cb-text-accent hover:underline"
              title="当前为浏览器在线试玩版；下载桌面端可获得本地 SQLite 与 xTB/OpenBabel 支持"
            >
              <Download className="w-3 h-3" />
              在线试玩版 · 下载桌面版
            </a>
          )}
        </div>
      </footer>

      {/* 拖放导入浮层 */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-40 bg-sky-950/75 border-2 border-dashed cb-border-accent-soft flex items-center justify-center pointer-events-none">
          <div className="rounded-xl bg-slate-900/95 border cb-border-accent-soft px-6 py-4 text-center shadow-2xl">
            <div className="text-sm font-semibold cb-text-accent">
              松手即可导入化学文件
            </div>
            <div className="text-xs text-slate-400 mt-1">
              支持 Carbene 工程 (.r2c / .chemdoc)、Smart-PNG、Smart-SVG、.mol/.sdf、.cube、晶体 .cif 与实测波谱 .jdx/.dx
            </div>
          </div>
        </div>
      )}

      {/* 关闭软件逐画布保存确认弹窗 */}
      {closePromptQueue && closePromptQueue[closePromptIdx] && (
        <div
          data-modal-overlay="true"
          data-layer="modal"
          role="dialog"
          aria-modal="true"
          onWheel={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="cb-bauhaus-card w-full max-w-md bg-[var(--cb-surface)] text-[var(--cb-ink)] shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-100">
                  关闭前是否保存画布更改？
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  画布 {closePromptIdx + 1} / {closePromptQueue.length}：
                  <span className="font-semibold cb-text-accent ml-1">
                    「{closePromptQueue[closePromptIdx].title}」
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('cancel')}
                className="cb-btn-ghost p-1 text-slate-400 hover:text-slate-100"
                title="取消关闭（Esc）"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-[11px] text-slate-400 leading-relaxed bg-slate-950/60 border border-slate-800 px-3 py-2">
              选择「保存」将把当前画布保存为 <span className="font-mono text-slate-300">.r2c</span> 工程文件；若发生意外崩溃，软件已定时自动备份至数据目录的 <span className="font-mono text-slate-300">autosave</span> 文件夹。
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('cancel')}
                className="cb-btn-secondary px-3 py-1.5 text-xs font-medium"
              >
                取消
              </button>
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('discard')}
                className="cb-btn-secondary px-3 py-1.5 text-xs font-medium cb-text-warn cb-border-warn-soft"
              >
                不保存
              </button>
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('save_as')}
                className="cb-btn-secondary px-3 py-1.5 text-xs font-medium cb-text-accent cb-border-accent-soft"
              >
                另存为
              </button>
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('save')}
                className="cb-btn-primary px-3 py-1.5 text-xs font-semibold"
              >
                保存
              </button>
            </div>
            {closePromptMode === 'app' && closePromptQueue.length > 1 && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  disabled={closeBusy}
                  onClick={() => void handleClosePromptDecision('discard_all')}
                  className="cb-major-active px-3 py-1.5 text-xs font-semibold"
                >
                  不保存所有
                </button>
                <button
                  type="button"
                  disabled={closeBusy}
                  onClick={() => void handleClosePromptDecision('save_all')}
                  className="cb-btn-primary px-3 py-1.5 text-xs font-semibold"
                >
                  保存所有 ({closePromptQueue.length - closePromptIdx})
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {showExportModal && <ExportEnginesModal />}
        {showEnginesModal && <LocalEnginesModal />}
        {showPredictModal && <ReactionPredictModal />}
        {showSandboxModal && <SandboxLabModal />}
        {showQuantumModal && <QuantumLabModal />}
        {showPeriodicModal && <PeriodicTableModal />}
        {showThemeModal && <ThemeModal />}
        {showEncyclopediaModal && <EncyclopediaModal />}
        {showOcsrModal && <OcsrModal />}
        {showRetroModal && <RetrosynthesisModal />}
        {showAdcrModal && <AdcrModal />}
        {showBatchDrawer && <BatchSdfModal />}
        {showPhaseModal && <PhaseDiagramModal />}
        {showMacroLabModal && <MacroLabModal />}
        {showCrystalModal && <CrystalLabModal />}
        {showIsomerModal && <IsomerExplorerModal />}
        {showWorkbenchModal && <LabWorkbenchModal />}
        {showNuclearModal && <NuclearChemModal />}
      </Suspense>
      <CommandPalette />
    </div>
  );
};

export default App;
