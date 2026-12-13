import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cpu, Download, Plus, X } from 'lucide-react';
import { InfiniteCanvas } from './canvas/InfiniteCanvas';
import { StoichBar } from './canvas/StoichBar';
import { Editor2DCanvas } from './editor2d/Editor2DCanvas';
import { isTauriRuntime } from './kernel/kernelBridge';
import { computeSummary } from './kernel/localKernel';
import { ensureExtendedReactionKbLoaded } from './kernel/reactionKnowledgeBase';
import { ensureExtendedSubstancesLoaded } from './kernel/substanceEncyclopedia';
import { ensureExtendedTemplatesLoaded } from './kernel/templateLibrary';
import { useWorkspaceStore } from './store/useWorkspaceStore';
import { CommandPalette } from './ui/CommandPalette';
import { TopToolbar } from './ui/TopToolbar';

// 按需懒加载重型抽屉与弹窗（显著缩小首屏 JS 体积）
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

export const App: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const show3DDrawer = useWorkspaceStore((s) => s.show3DDrawer);
  const showCopilotDrawer = useWorkspaceStore((s) => s.showCopilotDrawer);
  const showBatchDrawer = useWorkspaceStore((s) => s.showBatchDrawer);
  const showExportModal = useWorkspaceStore((s) => s.showExportModal);
  const showPredictModal = useWorkspaceStore((s) => s.showPredictModal);
  const showSandboxModal = useWorkspaceStore((s) => s.showSandboxModal);
  const showQuantumModal = useWorkspaceStore((s) => s.showQuantumModal);
  const showPeriodicModal = useWorkspaceStore((s) => s.showPeriodicModal);
  const showThemeModal = useWorkspaceStore((s) => s.showThemeModal);
const showEncyclopediaModal = useWorkspaceStore((s) => s.showEncyclopediaModal);
const showOcsrModal = useWorkspaceStore((s) => s.showOcsrModal);
  const showRetroModal = useWorkspaceStore((s) => s.showRetroModal);
  const statusMessage = useWorkspaceStore((s) => s.statusMessage);
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const refreshActive3D = useWorkspaceStore((s) => s.refreshActive3D);
  const refreshCapabilities = useWorkspaceStore((s) => s.refreshCapabilities);
  const hydratePersistedConfig = useWorkspaceStore((s) => s.hydratePersistedConfig);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const newTab = useWorkspaceStore((s) => s.newTab);
  const switchTab = useWorkspaceStore((s) => s.switchTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const locale = useWorkspaceStore((s) => s.locale);

  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
  const summary = activeNode ? computeSummary(activeNode.graph) : null;

  useEffect(() => {
    void Promise.all([
      ensureExtendedSubstancesLoaded(),
      ensureExtendedTemplatesLoaded(),
      ensureExtendedReactionKbLoaded(),
    ]);
    void hydratePersistedConfig().then(() => {
      void refreshCapabilities();
      void refreshActive3D();
    });
  }, [hydratePersistedConfig, refreshCapabilities, refreshActive3D]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const st = useWorkspaceStore.getState();
        if (st.commandPaletteOpen) {
          st.setCommandPaletteOpen(false);
          return;
        }
        if (st.showExportModal) { st.setShowExportModal(false); return; }
        if (st.showRetroModal) { st.setShowRetroModal(false); return; }
        if (st.showPredictModal) { st.setShowPredictModal(false); return; }
        if (st.showSandboxModal) { st.setShowSandboxModal(false); return; }
        if (st.showQuantumModal) { st.setShowQuantumModal(false); return; }
        if (st.showPeriodicModal) { st.setShowPeriodicModal(false); return; }
        if (st.showEncyclopediaModal) { st.setShowEncyclopediaModal(false); return; }
        if (st.showOcsrModal) { st.setShowOcsrModal(false); return; }
        if (st.showThemeModal) { st.setShowThemeModal(false); return; }
        if (st.showBatchDrawer) { st.toggleBatchDrawer(); return; }
        return;
      }
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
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
  }, [undo, redo]);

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
      <TopToolbar />

      {/* 多文档标签栏（支持多路线并行对照） */}
      <div className="h-8 shrink-0 bg-slate-950/90 border-b border-slate-800/80 px-3 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const displayTitle = isActive ? (doc.title || tab.title) : tab.title;
          return (
            <div
              key={tab.id}
              className={`group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))] border transition-colors shrink-0 ${
                isActive
                  ? 'bg-slate-800 text-slate-100 border-slate-700 font-medium'
                  : 'bg-slate-900/60 text-slate-400 border-transparent hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => switchTab(tab.id)}
                className="truncate max-w-[140px] text-left"
                title={displayTitle}
              >
                {displayTitle}
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  onClick={() => closeTab(tab.id)}
                  aria-label="Close tab"
                  className="p-0.5 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-700"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => newTab()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 shrink-0"
          title={locale === 'en' ? 'New workspace tab' : '新建工作区标签页'}
        >
          <Plus className="w-3 h-3" />
          <span className="hidden sm:inline">{locale === 'en' ? 'New Tab' : '新标签'}</span>
        </button>
      </div>

      {/* 主工作区：左侧统一画布（无限画布 / 2D 编辑器） + 右侧可折叠 3D 与 AI 抽屉 */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 relative overflow-hidden flex flex-col">
            {editingNodeId ? <Editor2DCanvas /> : <InfiniteCanvas />}
          </div>

          {/* 上下文自适应生长：检测到反应边时浮现投料计算栏 */}
          {!editingNodeId && <StoichBar />}

          {/* 底部可折叠抽屉：多分子 SDF 高通量筛选表 */}
          {showBatchDrawer && (
            <Suspense fallback={null}>
              <BatchSdfDrawer />
            </Suspense>
          )}
        </main>

        {/* 右侧统一分子检查器（3D 体积轨道 / HOSE 波谱 / CIP 手性与量化 / 48 模板与生物大分子 / 晶体场与滴定） */}
        {show3DDrawer && (
          <Suspense fallback={null}>
            <MolecularInspectorDrawer />
          </Suspense>
        )}

        {/* 右侧可折叠抽屉：确定性查库与 AI 化学副驾驶 */}
        {showCopilotDrawer && (
          <Suspense fallback={null}>
            <CopilotDrawer />
          </Suspense>
        )}
      </div>

      {/* 底部精简状态栏 */}
      <footer className="min-h-7 shrink-0 bg-slate-900 border-t border-slate-800 px-3 py-1 flex items-center justify-between gap-3 whitespace-nowrap text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 overflow-x-auto no-scrollbar">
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
          <span className="truncate max-w-[360px] min-w-0 text-slate-300">{statusMessage}</span>
          {isTauriRuntime() ? (
            <button
              type="button"
              onClick={openEnginesModal}
              title="点击打开计算引擎中心（配置/安装 ReactionT5、GFN2-xTB、OpenBabel）"
              className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-800 text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-400 hover:text-slate-200 transition-colors"
            >
              <Cpu className="w-3 h-3" />
              {reactionModelStatus?.installed ? 'ReactionT5✓' : 'ReactionT5○'} ·{' '}
              {capabilities?.xtb.available ? 'xTB✓' : 'xTB○'} ·{' '}
              {capabilities?.obabel.available ? 'obabel✓' : 'obabel○'}
            </button>
          ) : (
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
              支持 Smart-PNG（自动还原可编辑分子图）、Smart-SVG、.mol、多分子 .sdf 与 .chemdoc
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {showExportModal && <ExportEnginesModal />}
        {showPredictModal && <ReactionPredictModal />}
        {showSandboxModal && <SandboxLabModal />}
        {showQuantumModal && <QuantumLabModal />}
        {showPeriodicModal && <PeriodicTableModal />}
        {showThemeModal && <ThemeModal />}
        {showEncyclopediaModal && <EncyclopediaModal />}
        {showOcsrModal && <OcsrModal />}
        {showRetroModal && <RetrosynthesisModal />}
      </Suspense>
      <CommandPalette />
    </div>
  );
};

export default App;
