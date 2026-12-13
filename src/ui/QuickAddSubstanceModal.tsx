import React, { useState } from 'react';
import { Atom, FlaskConical, Plus, Search, Sparkles, X } from 'lucide-react';
import {
  buildPresetGraph,
  QUICK_SUBSTANCE_PRESETS,
  type QuickSubstanceDomain,
  type QuickSubstancePreset,
} from '../kernel/universalReactionSandbox';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

interface QuickAddSubstanceModalProps {
  onClose: () => void;
}

const DOMAIN_TABS: Array<{ id: QuickSubstanceDomain | 'lookup'; label: string }> = [
  { id: 'carbene_radical', label: '卡宾 / 自由基' },
  { id: 'inorganic', label: '无机酸碱盐' },
  { id: 'coordination', label: '配合物 / 金属' },
  { id: 'organic', label: '经典有机' },
  { id: 'lookup', label: '查库 / SMILES' },
];

export const QuickAddSubstanceModal: React.FC<QuickAddSubstanceModalProps> = ({ onClose }) => {
  const addPresetSubstanceNode = useWorkspaceStore((s) => s.addPresetSubstanceNode);
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);

  const [tab, setTab] = useState<QuickSubstanceDomain | 'lookup'>('carbene_radical');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  const presets = QUICK_SUBSTANCE_PRESETS.filter((p) => p.domain === tab);

  const handleInsertPreset = async (preset: QuickSubstancePreset) => {
    const graph = buildPresetGraph(
      `preset-${preset.id}-${Date.now()}`,
      preset.atoms,
      preset.bonds,
      Boolean(preset.explicitH)
    );
    await addPresetSubstanceNode({
      title: preset.title,
      graph,
      kind: preset.kind,
      spinLabel: preset.spinLabel,
      notes: preset.notes,
    });
  };

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    try {
      await importByNameOrSmiles(q);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[82vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-sky-400" />
            <span className="font-semibold text-sm text-slate-100">
              添加物质到画布（有机 · 无机 · 配合物 · 卡宾/自由基）
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                addBlankNode();
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
            >
              <Atom className="w-3.5 h-3.5 text-sky-400" />
              新建空白手绘节点
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 分类标签条 */}
        <div className="px-4 py-2 border-b border-slate-800 bg-slate-950/50 flex flex-wrap items-center gap-1.5">
          {DOMAIN_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                tab === t.id
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
          <span className="ml-auto text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
            提示：添加 2 种及以上物质后，在画布按 Shift 多选即可一键自动推演反应
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'lookup' ? (
            <form onSubmit={(e) => void handleLookupSubmit(e)} className="space-y-3 max-w-xl mx-auto py-4">
              <div className="text-slate-300 leading-relaxed">
                输入中英文化学名、CAS 号、SMILES，或生物序列（<span className="font-mono text-sky-300">pep:AGFV</span> / <span className="font-mono text-sky-300">dna:ATGC</span>），自动从本地 1.58 万离线库与 PubChem 导入：
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="例如：金刚烷胺、立方烷、768-94-5、顺铂、c1ccccc1"
                    className="w-full pl-8 pr-3 py-2 rounded-md bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    autoFocus
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold disabled:opacity-50"
                >
                  {busy ? '导入中…' : '导入画布'}
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-sky-500/50 transition-colors flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">{p.title}</span>
                      <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 shrink-0">
                        {p.formulaHint}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[calc(0.625rem*var(--cb-text-scale))]">
                        {p.tag}
                      </span>
                      {p.spinLabel && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[calc(0.625rem*var(--cb-text-scale))]">
                          {p.spinLabel}
                        </span>
                      )}
                    </div>
                    <p className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 mt-1.5 leading-relaxed">
                      {p.notes}
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleInsertPreset(p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-medium"
                    >
                      <Plus className="w-3 h-3" />
                      放到画布
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            沙盒推荐组合：氯仿 + HO⁻、:CCl₂ + 顺-2-丁烯、:CH₂ + 顺-2-丁烯、BF₃ + :NH₃、[Co(NH₃)₅Cl]²⁺ + H₂O、Na + H₂O
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
