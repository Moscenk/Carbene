import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Plus, Sparkles, X } from 'lucide-react';
import { exportV2000Molfile } from '../kernel/dagAndExport';
import { batchSubstructureFilterWorker } from '../services/oclWorkerClient';
import { saveTextFile } from '../kernel/kernelBridge';
import { MECHANISM_PRESETS } from '../kernel/mechanismPresets';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export const BatchSdfDrawer: React.FC = () => {
  const rows = useWorkspaceStore((s) => s.batchRows);
  const sourceName = useWorkspaceStore((s) => s.batchSourceName);
  const toggleBatchDrawer = useWorkspaceStore((s) => s.toggleBatchDrawer);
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
    <section className="h-56 shrink-0 bg-slate-900 border-t border-slate-800 flex flex-col overflow-hidden text-xs">
      <div className="h-9 px-3 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
          <span className="font-semibold text-slate-100">多分子 SDF 高通量筛选</span>
          {sourceName && <span className="text-slate-400">· {sourceName}</span>}
          <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">
            {filtered.length} / {rows.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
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
              title="后台 Web Worker 执行 OpenChemLib SSSearcher 子结构过滤"
              className="w-32 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-200 font-mono"
            />
          </label>
          {substructBusy && (
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-sky-300 font-mono">筛选中…</span>
          )}
          {substructErr && (
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-rose-300 font-mono" title={substructErr}>
              SMILES 无效
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleLoadDemoSdf()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 text-[calc(0.6875rem*var(--cb-text-scale))]"
          >
            <Sparkles className="w-3 h-3" />
            加载演示 SDF
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 border border-emerald-500/40 text-emerald-300 text-[calc(0.6875rem*var(--cb-text-scale))]"
          >
            <Download className="w-3 h-3" />
            导出 CSV
          </button>
          <button
            type="button"
            onClick={toggleBatchDrawer}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-3.5 h-3.5" />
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
                <tr key={r.index} className="hover:bg-sky-500/10">
                  <td className="py-1.5 px-3 font-mono text-slate-500">{r.index}</td>
                  <td className="py-1.5 px-3 font-medium text-slate-200">{r.name}</td>
                  <td className="py-1.5 px-3 font-mono text-sky-300">{r.formula}</td>
                  <td className="py-1.5 px-3 font-mono">{r.mol_weight.toFixed(2)}</td>
                  <td className="py-1.5 px-3 font-mono">
                    {r.hbd_count}/{r.hba_count}
                  </td>
                  <td className="py-1.5 px-3">
                    <span
                      className={`text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded ${
                        r.lipinski_violations <= 1
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      违背 {r.lipinski_violations} 项
                    </span>
                  </td>
                  <td className="py-1.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => void importGraphAsNewNode(r.name, r.graph, 'SDF 筛选导入')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[calc(0.6875rem*var(--cb-text-scale))]"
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
    </section>
  );
};
