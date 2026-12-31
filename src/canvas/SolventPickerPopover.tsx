import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Droplets, Plus, Sparkles, Star } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { recommendOptimalSolvent } from '../kernel/propertyReactivityEngine';
import { COMMON_SOLVENT_CARDS, identifySolventCard } from '../data/solventDescriptors';
import type { SandboxSolvent } from '../kernel/universalReactionSandbox';

const SOLVENT_ID_TO_OPTION = new Map(COMMON_SOLVENT_CARDS.map((s) => [s.solventId, s]));

export const SolventPickerPopover: React.FC = () => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const nodes = useWorkspaceStore((s) => s.doc.nodes);
  const selectedNodeIds = useWorkspaceStore((s) => s.selectedNodeIds);
  const sandboxConditions = useWorkspaceStore((s) => s.sandboxConditions);
  const favoriteEntries = useWorkspaceStore((s) => s.favoriteEntries);
  const isEn = useWorkspaceStore((s) => s.nameDisplayLocale) === 'en';
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);
  const setSelectedNodeIds = useWorkspaceStore((s) => s.setSelectedNodeIds);
  const openEncyclopediaAtlasModal = useWorkspaceStore((s) => s.openEncyclopediaAtlasModal);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const pickedNodes = useMemo(() => nodes.filter((n) => selectedNodeIds.includes(n.id)), [nodes, selectedNodeIds]);
  const activeSolventLabel = useMemo(() => {
    for (const n of pickedNodes) {
      const m = identifySolventCard({ graph: n.graph, title: n.title });
      if (m) return m.descriptor.nameZh;
    }
    return null;
  }, [pickedNodes]);

  const solventRec = useMemo(() => recommendOptimalSolvent(pickedNodes.length > 0 ? pickedNodes : nodes.slice(0, 4), {
    tempK: sandboxConditions.tempK, pressureBar: sandboxConditions.pressureBar,
    wavelengthNm: sandboxConditions.wavelengthNm, lightMode: sandboxConditions.lightMode,
  }), [pickedNodes, nodes, sandboxConditions.tempK, sandboxConditions.pressureBar, sandboxConditions.wavelengthNm, sandboxConditions.lightMode]);

  const favoriteSolvents = useMemo(() => {
    const out: Array<{ id: string; nameZh: string; nameEn?: string; smiles: string; solventId: string }> = [];
    const seen = new Set<string>();
    for (const entry of favoriteEntries) {
      if (entry.kind !== 'substance' || !entry.payload.smiles) continue;
      const p = entry.payload;
      const hit = identifySolventCard({ graph: p.graphSnapshot, formula: p.formula, title: `${p.nameZh} ${p.nameEn ?? ''}` });
      if (!hit) continue;
      const key = `${hit.solventId}:${p.smiles}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id: entry.id, nameZh: p.nameZh, nameEn: p.nameEn, smiles: p.smiles, solventId: hit.solventId });
    }
    return out;
  }, [favoriteEntries]);

  const handleSelectOrAdd = async (opt: { nameZh: string; smiles: string; solventId: string }) => {
    setOpen(false);
    const prevSelected = useWorkspaceStore.getState().selectedNodeIds;
    const curNodes = useWorkspaceStore.getState().doc.nodes;
    const baseName = opt.nameZh.split(' ')[0];
    const existing = curNodes.find((n) => {
      const m = identifySolventCard({ graph: n.graph, title: n.title });
      return m && m.solventId === opt.solventId && (n.title.includes(baseName) || m.solventId !== 'protic_alcohol');
    });
    if (existing) { setSelectedNodeIds(Array.from(new Set([...prevSelected, existing.id]))); return; }
    await insertTemplateSmiles(opt.nameZh, opt.smiles, '溶剂卡片');
    const newId = useWorkspaceStore.getState().activeNodeId;
    if (newId) setSelectedNodeIds(Array.from(new Set([...prevSelected, newId])));
  };

  const recOpt = SOLVENT_ID_TO_OPTION.get(solventRec.solvent);

  return (
    <div ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border text-[calc(0.625rem*var(--cb-text-scale))] whitespace-nowrap transition-colors"
        style={{ borderColor: activeSolventLabel ? 'var(--cb-node-border-solvent)' : 'rgb(51 65 85)', color: activeSolventLabel ? 'var(--cb-node-border-solvent)' : 'rgb(226 232 240)' }}
        title={isEn ? `Solvent (Recommended: ${solventRec.label} — ${solventRec.reason})` : `选择溶剂卡片（推荐：${solventRec.label} — ${solventRec.reason}）`}
      >
        <Droplets className="w-3 h-3 shrink-0" style={{ color: 'var(--cb-node-border-solvent)' }} />
        <span>{activeSolventLabel ? `${isEn ? 'Solvent' : '溶剂'}·${activeSolventLabel}` : isEn ? 'Solvent' : '溶剂'}</span>
        <ChevronDown className="w-3 h-3 opacity-75" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-72 rounded-lg border border-slate-700 bg-slate-950/95 backdrop-blur-md shadow-2xl p-2 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-200 space-y-2" onMouseDown={(e) => e.stopPropagation()}>
          <div className="rounded-md border border-slate-800 bg-slate-900/80 p-2 space-y-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-semibold text-[calc(0.625rem*var(--cb-text-scale))]" style={{ color: 'var(--cb-node-border-solvent)' }}>
                <Sparkles className="w-3 h-3" />
                {isEn ? 'Recommended Solvent' : '推荐溶剂'}
              </span>
              {recOpt ? (
                <button type="button" onClick={() => void handleSelectOrAdd(recOpt)} className="px-1.5 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] font-medium hover:brightness-110 transition" style={{ borderColor: 'var(--cb-node-border-solvent)', color: 'var(--cb-node-border-solvent)', backgroundColor: 'color-mix(in srgb, var(--cb-node-border-solvent) 12%, transparent)' }}>
                  + {solventRec.label}
                </button>
              ) : (
                <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[calc(0.625rem*var(--cb-text-scale))]">{solventRec.label}</span>
              )}
            </div>
            <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 leading-snug">{solventRec.reason}</p>
          </div>

          {favoriteSolvents.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-amber-400 px-0.5">
                <Star className="w-3 h-3 fill-amber-400" />
                {isEn ? 'Favorited Solvents' : '收藏夹溶剂'}
              </div>
              <div className="flex flex-wrap gap-1">
                {favoriteSolvents.map((fav) => (
                  <button key={fav.id} type="button" onClick={() => void handleSelectOrAdd(fav)} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/35 text-amber-200 text-[calc(0.625rem*var(--cb-text-scale))]" title={fav.smiles}>
                    {isEn && fav.nameEn ? fav.nameEn : fav.nameZh}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-400 px-0.5">
              {isEn ? 'Common Solvents (Add & Select)' : '常用溶剂（点击上画布并选中）'}
            </div>
            <div className="grid grid-cols-2 gap-1 max-h-44 overflow-y-auto pr-0.5">
              {COMMON_SOLVENT_CARDS.map((opt) => {
                const isRec = solventRec.solvent === opt.solventId;
                const isAvoid = solventRec.avoidSolvents.includes(opt.solventId as SandboxSolvent);
                return (
                  <button key={`${opt.solventId}-${opt.smiles}`} type="button" onClick={() => void handleSelectOrAdd(opt)} className={`flex items-center justify-between gap-1 px-1.5 py-1 rounded border text-left text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${isAvoid ? 'border-rose-500/40 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20' : isRec ? 'border-teal-500/50 bg-teal-500/15 hover:bg-teal-500/25' : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:bg-slate-800'}`} style={isRec && !isAvoid ? { color: 'var(--cb-node-border-solvent)' } : undefined} title={isAvoid ? '当前体系慎用该溶剂' : `${opt.nameZh} (${opt.smiles})`}>
                    <span className="truncate">{isEn ? opt.nameEn : opt.nameZh.replace(/\s*\(.*\)$/, '')}</span>
                    <span className="font-mono text-[calc(0.5625rem*var(--cb-text-scale))] opacity-70 shrink-0">{opt.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <button type="button" onClick={() => { setOpen(false); openEncyclopediaAtlasModal({ tab: 'encyclopedia', query: '' }); }} className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[calc(0.625rem*var(--cb-text-scale))] font-medium transition-colors">
            <Plus className="w-3.5 h-3.5" style={{ color: 'var(--cb-node-border-solvent)' }} />
            {isEn ? 'Browse Substance Library…' : '跳转到添加物质界面选择更多溶剂…'}
          </button>
        </div>
      )}
    </div>
  );
};
