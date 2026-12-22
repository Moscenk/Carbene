import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Cpu, Download, FileText, Plus, X } from 'lucide-react';
import { InfiniteCanvas } from './canvas/InfiniteCanvas';
import { StoichBar } from './canvas/StoichBar';
import { Editor2DCanvas } from './editor2d/Editor2DCanvas';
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
const BatchSdfDrawer = lazy(() =>
  import('./ui/BatchSdfDrawer').then((m) => ({ default: m.BatchSdfDrawer }))
);
const CopilotDrawer = lazy(() =>
  import('./ui/CopilotDrawer').then((m) => ({ default: m.CopilotDrawer }))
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

export const App: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const show3DDrawer = useWorkspaceStore((s) => s.show3DDrawer);
  const showCopilotDrawer = useWorkspaceStore((s) => s.showCopilotDrawer);
  const showBatchDrawer = useWorkspaceStore((s) => s.showBatchDrawer);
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
  const showPhaseModal = useWorkspaceStore((s) => s.showPhaseModal);
  const showMacroLabModal = useWorkspaceStore((s) => s.showMacroLabModal);
  const showCrystalModal = useWorkspaceStore((s) => s.showCrystalModal);
  const showIsomerModal = useWorkspaceStore((s) => s.showIsomerModal);
  const showWorkbenchModal = useWorkspaceStore((s) => s.showWorkbenchModal);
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
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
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
  const showScratchpad = useWorkspaceStore((s) => s.showScratchpad);
  const toggleScratchpad = useWorkspaceStore((s) => s.toggleScratchpad);
  const hasScratchpadContent = Boolean(
    doc.scratchpad &&
      (doc.scratchpad.text.trim().length > 0 ||
        doc.scratchpad.drawingDataUrl ||
        doc.scratchpad.images.length > 0)
  );
  const [tabCtxMenu, setTabCtxMenu] = useState<{ x: number; y: number; tabId: string } | null>(null);
  const [closePromptQueue, setClosePromptQueue] = useState<Array<{ id: string; title: string }> | null>(null);
  const [closePromptMode, setClosePromptMode] = useState<'app' | 'tab'>('app');
  const [closePromptIdx, setClosePromptIdx] = useState(0);
  const [closeBusy, setCloseBusy] = useState(false);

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
      // 若开启了启动时自动检查更新，静默探测一次新版本并在顶栏状态灯提醒
      if (useWorkspaceStore.getState().autoCheckUpdate) {
        import('./kernel/kernelBridge')
          .then(({ checkAppUpdate }) => checkAppUpdate())
          .then((info) => {
            if (info.hasUpdate) {
              useWorkspaceStore
                .getState()
                .flashStatusLight('warning', `发现新版本 v${info.latestVersion}（可在设置中一键更新）`);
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
        for (const item of closePromptQueue.slice(closePromptIdx)) {
          await st.saveTabById(item.id);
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
        const ok = await st.saveTabById(curItem.id, { forceSaveAs: action === 'save_as' });
        if (!ok) {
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
        const st = useWorkspaceStore.getState();
        if (st.showScratchpad) {
          st.setShowScratchpad(false);
          return;
        }
        if (st.commandPaletteOpen) {
          st.setCommandPaletteOpen(false);
          return;
        }
        if (st.showExportModal) { st.setShowExportModal(false); return; }
        if (st.showEnginesModal) { st.setShowEnginesModal(false); return; }
        if (st.showRetroModal) { st.setShowRetroModal(false); return; }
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
                className="w-28 px-1.5 py-0.5 rounded bg-slate-950 border border-sky-400 text-slate-100 text-[11px] focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onDoubleClick={() => {
                  setProjectNameDraft(projectName);
                  setEditingProjectName(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-slate-400 hover:text-sky-300 hover:bg-slate-800/60 transition-colors max-w-[132px]"
                title={`当前项目：${projectName}（双击重命名，含 ${tabs.length} 个画布）`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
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
                    className="w-28 px-1 py-0.5 rounded bg-slate-950 border border-sky-400 text-slate-100 text-[11px] focus:outline-none"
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
                  className={`p-0.5 rounded-full hover:bg-rose-500/20 hover:text-rose-400 transition-opacity ${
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
        </div>

        {/* 新建空白分子节点按钮（主工具栏已将「新画布」置于主位） */}
        <div className="relative flex items-center gap-0.5 pb-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              addBlankNode();
            }}
            className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold"
            title={locale === 'en' ? 'New blank molecule node' : '新建空白分子节点'}
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{locale === 'en' ? 'New Node' : '新节点'}</span>
          </button>
          <button
            type="button"
            onClick={toggleScratchpad}
            className={`relative px-2 py-1 inline-flex items-center justify-center transition-colors ${
              showScratchpad ? 'cb-btn-ghost-active border border-slate-600' : 'cb-btn-secondary'
            }`}
            title="打开/关闭当前画布草稿纸（自由记笔记 · 手绘 · 贴图，默认随画布保存并支持单独导出）"
          >
            <FileText className="w-3.5 h-3.5" />
            {hasScratchpadContent && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-sky-500" />
            )}
          </button>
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
              <Copy className="w-3 h-3 text-sky-400" />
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
              className="w-full text-left px-3 py-1.5 hover:bg-rose-500/20 text-rose-300 border-t border-slate-800"
            >
              {tabs.length <= 1 ? '关闭并重置画布' : '关闭此标签页'}
            </button>
          </div>
        )}
      </div>

      {/* 主工作区：左侧统一画布（无限画布 / 2D 编辑器） + 右侧可折叠 3D 与 AI 抽屉 */}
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

          {/* 上下文自适应生长：检测到反应边时浮现投料计算栏 */}
          {!editingNodeId && (
            <div data-layer="drawer">
              <StoichBar />
            </div>
          )}

          {/* 底部可折叠抽屉：多分子 SDF 高通量筛选表 */}
          {showBatchDrawer && (
            <div data-layer="drawer">
              <Suspense fallback={null}>
                <BatchSdfDrawer />
              </Suspense>
            </div>
          )}
        </main>

        {/* 右侧统一分子检查器（3D 体积轨道 / HOSE 波谱 / CIP 手性与量化 / 48 模板与生物大分子 / 晶体场与滴定） */}
        {show3DDrawer && (
          <div data-layer="drawer" className="cb-drawer-shell flex min-h-0 shrink-0">
            <Suspense fallback={null}>
              <MolecularInspectorDrawer />
            </Suspense>
          </div>
        )}

        {/* 独立最右侧边栏：AI 化学助手（固定插在分子检查器等专门组件窗口右侧，互不互斥、可同时出现或各自关闭） */}
        {showCopilotDrawer && (
          <div data-layer="drawer" className="cb-drawer-shell flex min-h-0 shrink-0 border-l border-slate-800">
            <Suspense fallback={null}>
              <CopilotDrawer />
            </Suspense>
          </div>
        )}
      </div>

      {/* 底部精简状态栏（构成主义平面色块 + 统一 1px 顶线） */}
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
              <span className="font-mono text-sky-300 shrink-0">{summary.formula}</span>
              <span className="font-mono shrink-0">MW {summary.mol_weight.toFixed(2)}</span>
              <span className="font-mono hidden md:inline shrink-0">
                Exact {summary.exact_mass.toFixed(4)}
              </span>
              <span className="hidden lg:inline shrink-0">
                HBD {summary.hbd_count} / HBA {summary.hba_count}
              </span>
              {(activeNode?.graph.overlays.diagnostics.length ?? 0) > 0 ? (
                <span className="inline-flex items-center gap-1 text-amber-300 shrink-0">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  {(activeNode?.graph.overlays.diagnostics.length ?? 0)} 项化合价/配位提示
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-400 shrink-0">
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
                  <span className="text-emerald-400 font-bold" title="全部 32 模型已就绪">✓</span>
                ) : installedModels >= 16 ? (
                  <span className="text-amber-400 font-bold" title="已达到 Lite/Standard 模型基线，可按需补齐至 32">≈</span>
                ) : (
                  <span className="text-rose-400 font-bold" title="已安装模型少于 Lite 16 基线，点击补齐">✗</span>
                )}
              </button>
            );
          })() : (
            <a
              href="https://github.com/Moscenk/Carbene/releases/latest"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] text-sky-400 hover:underline"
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
        <div className="fixed inset-0 z-40 bg-sky-950/75 border-2 border-dashed border-sky-400 flex items-center justify-center pointer-events-none">
          <div className="rounded-xl bg-slate-900/95 border border-sky-500/50 px-6 py-4 text-center shadow-2xl">
            <div className="text-sm font-semibold text-sky-300">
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
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-100">
                  关闭前是否保存画布更改？
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  画布 {closePromptIdx + 1} / {closePromptQueue.length}：
                  <span className="font-semibold text-sky-300 ml-1">
                    「{closePromptQueue[closePromptIdx].title}」
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('cancel')}
                className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                title="取消关闭"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-[11px] text-slate-400 leading-relaxed bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-2">
              选择「保存」将把当前画布保存为 <span className="font-mono text-slate-300">.r2c</span> 工程文件；若发生意外崩溃，软件已定时自动备份至数据目录的 <span className="font-mono text-slate-300">autosave</span> 文件夹。
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('cancel')}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
              >
                取消
              </button>
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('discard')}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-500/40"
              >
                不保存
              </button>
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('save_as')}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/40"
              >
                另存为
              </button>
              <button
                type="button"
                disabled={closeBusy}
                onClick={() => void handleClosePromptDecision('save')}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-700 hover:bg-sky-600 text-white"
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
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600/90 hover:bg-rose-500 text-white border border-rose-400/50"
                >
                  不保存所有
                </button>
                <button
                  type="button"
                  disabled={closeBusy}
                  onClick={() => void handleClosePromptDecision('save_all')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white border border-emerald-400/50"
                >
                  保存所有 ({closePromptQueue.length - closePromptIdx})
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <ScratchpadModal />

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
        {showPhaseModal && <PhaseDiagramModal />}
        {showMacroLabModal && <MacroLabModal />}
        {showCrystalModal && <CrystalLabModal />}
        {showIsomerModal && <IsomerExplorerModal />}
        {showWorkbenchModal && <LabWorkbenchModal />}
      </Suspense>
      <CommandPalette />
    </div>
  );
};

export default App;
