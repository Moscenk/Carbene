import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Plus, Sparkles, X } from 'lucide-react';
import { exportV2000Molfile } from '../kernel/dagAndExport';
import { batchSubstructureFilterWorker } from '../services/oclWorkerClient';
import { saveTextFile } from '../kernel/kernelBridge';
import { MECHANISM_PRESETS } from '../kernel/mechanismPresets';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { DockablePanelShell } from './DockablePanelShell';

export const BatchSdfContent: React.FC = () => {
  const rows = useWorkspaceStore((s) => s.batchRows);
  const sourceName = useWorkspaceStore((s) => s.batchSourceName);
  const importGraphAsNewNode = useWorkspaceStore((s) => s.importGraphAsNewNode);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);

  const [maxMw, setMaxMw] = useState('');
  const [lipinskiOnly, setLipinskiOnly] = useState(false);
  const [substructQuery, setSubstructQuery] = useState('');
  const [substructMatches, setSubstructMatches] = useState<Set<number> | null>(null);
  const [substructBusy, setSubstructBusy] = useState(false);
  const [substructErr, setSubstructErr] = useState<string | null>(null);

  useEffect(() => {
    const q = substructQuery.trim();
    if (!q || rows.length === 0) {
      setSubstructMatches(null);
      setSubstructErr(null);
      setSubstructBusy(false);
      return;
    }
    let cancelled = false;
    setSubstructBusy(true);
    setSubstructErr(null);
    const items = rows.map((r) => ({
      index: r.index,
      molfile: exportV2000Molfile(r.graph, r.name),
    }));
    batchSubstructureFilterWorker(q, items)
      .then((matched) => {
        if (!cancelled) {
          setSubstructMatches(new Set(matched));
          setSubstructBusy(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSubstructMatches(null);
          setSubstructErr(err instanceof Error ? err.message : '子结构解析失败');
          setSubstructBusy(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [substructQuery, rows]);

  const filtered = useMemo(() => {
    const mwLim = maxMw.trim() ? Number(maxMw) : null;
    return rows.filter((r) => {
      if (lipinskiOnly && r.lipinski_violations > 1) return false;
      if (mwLim !== null && !Number.isNaN(mwLim) && r.mol_weight > mwLim) return false;
      if (substructMatches !== null && !substructMatches.has(r.index)) return false;
      return true;
    });
  }, [rows, maxMw, lipinskiOnly, substructMatches]);

  const handleLoadDemoSdf = async () => {
    const sdf = MECHANISM_PRESETS.map(
      (p) => `${exportV2000Molfile(p.graph, p.name)}\n$$$$\n`
    ).join('');
    await importRawFile('Carbene_Demo_Library.sdf', 'sdf', sdf);
  };

  const handleExportCsv = async () => {
    if (filtered.length === 0) return;
    const header = 'Index,Name,Formula,MW,ExactMass,HBD,HBA,LipinskiViolations';
    const body = filtered
      .map(
        (r) =>
          `${r.index},"${r.name.replace(/"/g, '""')}",${r.formula},${r.mol_weight},${r.exact_mass},${r.hbd_count},${r.hba_count},${r.lipinski_violations}`
      )
      .join('\n');
    await saveTextFile('carbene_batch_filtered.csv', 'CSV 表格', ['csv'], `\uFEFF${header}\n${body}`);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs bg-[var(--cb-surface)] text-[var(--cb-ink)]">
      <div className="px-3 py-1.5 bg-[var(--cb-surface-alt)] border-b border-[color:var(--cb-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FileSpreadsheet className="w-3.5 h-3.5 cb-text-success shrink-0" />
          <span className="font-semibold truncate">多分子 SDF 高通量筛选</span>
          {sourceName && <span className="text-[var(--cb-ink-muted)] truncate">· {sourceName}</span>}
          <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] cb-text-accent shrink-0">
            {filtered.length} / {rows.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
            <input
              type="checkbox"
              checked={lipinskiOnly}
              onChange={(e) => setLipinskiOnly(e.target.checked)}
            />
            仅 Lipinski ≤ 1
          </label>
          <label className="inline-flex items-center gap-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
            MW ≤
            <input
              type="number"
              value={maxMw}
              onChange={(e) => setMaxMw(e.target.value)}
              placeholder="500"
              className="w-16 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-200 font-mono"
            />
          </label>
          <label className="inline-flex items-center gap-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
            子结构
            <input
              type="text"
              value={substructQuery}
              onChange={(e) => setSubstructQuery(e.target.value)}
              placeholder="SMILES 如 c1ccccc1"
              title="后台执行子结构精确匹配"
              className="w-32 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-200 font-mono"
            />
          </label>
          {substructBusy && (
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] cb-text-accent font-mono">筛选中…</span>
          )}
          {substructErr && (
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] cb-text-danger font-mono" title={substructErr}>
              SMILES 无效
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleLoadDemoSdf()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded cb-btn-accent-soft border text-[calc(0.6875rem*var(--cb-text-scale))]"
          >
            <Sparkles className="w-3 h-3" />
            加载演示 SDF
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded cb-btn-success-soft disabled:opacity-40 border text-[calc(0.6875rem*var(--cb-text-scale))]"
          >
            <Download className="w-3 h-3" />
            导出 CSV
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="h-full flex items-center justify-center text-slate-500">
            将多分子 .sdf 文件直接拖入窗口即可自动解析筛选，或点击右上角“加载演示 SDF”
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-950 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-1.5 px-3">#</th>
                <th className="py-1.5 px-3">名称</th>
                <th className="py-1.5 px-3">分子式</th>
                <th className="py-1.5 px-3">MW</th>
                <th className="py-1.5 px-3">HBD/HBA</th>
                <th className="py-1.5 px-3">Lipinski</th>
                <th className="py-1.5 px-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((r) => (
                <tr key={r.index} className="hover:cb-bg-accent-soft-hover">
                  <td className="py-1.5 px-3 font-mono text-slate-500">{r.index}</td>
                  <td className="py-1.5 px-3 font-medium text-slate-200">{r.name}</td>
                  <td className="py-1.5 px-3 font-mono cb-text-accent">{r.formula}</td>
                  <td className="py-1.5 px-3 font-mono">{r.mol_weight.toFixed(2)}</td>
                  <td className="py-1.5 px-3 font-mono">
                    {r.hbd_count}/{r.hba_count}
                  </td>
                  <td className="py-1.5 px-3">
                    <span
                      className={`text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded ${
                        r.lipinski_violations <= 1
                          ? 'cb-bg-success-soft cb-text-success'
                          : 'cb-bg-warn-soft cb-text-warn'
                      }`}
                    >
                      违背 {r.lipinski_violations} 项
                    </span>
                  </td>
                  <td className="py-1.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => void importGraphAsNewNode(r.name, r.graph, 'SDF 筛选导入')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded cb-bg-accent-soft hover:cb-bg-accent-soft-hover cb-text-accent text-[calc(0.6875rem*var(--cb-text-scale))]"
                    >
                      <Plus className="w-3 h-3" />
                      加入画布
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export const BatchSdfDrawer: React.FC = () => {
  const toggleBatchDrawer = useWorkspaceStore((s) => s.toggleBatchDrawer);
  return (
    <DockablePanelShell
      panelId="batch-sdf"
      dockSide="bottom"
      defaultDockedSize={230}
      minDockedSize={160}
      maxDockedSize={520}
      defaultFloatRect={{ x: 180, y: 340, w: 780, h: 360 }}
      onClose={toggleBatchDrawer}
      closeTitle="收起批量筛选表"
      className="text-xs"
      headerContent={
        <div className="flex items-center gap-2 min-w-0">
          <FileSpreadsheet className="w-3.5 h-3.5 cb-text-success shrink-0" />
          <span className="font-semibold text-slate-100 shrink-0">多分子 SDF 高通量筛选</span>
        </div>
      }
    >
      <BatchSdfContent />
    </DockablePanelShell>
  );
};

export const BatchSdfModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showBatchDrawer);
  const toggleBatchDrawer = useWorkspaceStore((s) => s.toggleBatchDrawer);
  if (!open) return null;
  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-4"
      onMouseDown={toggleBatchDrawer}
    >
      <div
        className="w-full max-w-5xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl text-slate-100 overflow-hidden flex flex-col h-[78vh] select-text"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 cb-text-success" />
            <h2 className="text-sm font-semibold text-slate-100">批量筛选表（多分子 SDF 高通量筛选）</h2>
          </div>
          <button
            type="button"
            onClick={toggleBatchDrawer}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            aria-label="关闭批量筛选表"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">
          <BatchSdfContent />
        </div>
      </div>
    </div>
  );
};
