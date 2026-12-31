import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Droplets, Sparkles, Star } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { recommendOptimalSolvent } from '../kernel/propertyReactivityEngine';
import { COMMON_SOLVENT_CARDS, buildTwelveSlotSolventMenu, detectSelectedSpectatorSolvent, identifySolventCard } from '../data/solventDescriptors';

const SOLVENT_ID_TO_OPTION = new Map(COMMON_SOLVENT_CARDS.map((s) => [s.solventId, s]));

export const SolventPickerPopover: React.FC<{ openEdgeId?: string | null }> = ({ openEdgeId }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const nodes = useWorkspaceStore((s) => s.doc.nodes);
  const selectedNodeIds = useWorkspaceStore((s) => s.selectedNodeIds);
  const sandboxConditions = useWorkspaceStore((s) => s.sandboxConditions);
  const favoriteEntries = useWorkspaceStore((s) => s.favoriteEntries);
  const isEn = useWorkspaceStore((s) => s.nameDisplayLocale) === 'en';
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);
  const setSelectedNodeIds = useWorkspaceStore((s) => s.setSelectedNodeIds);
  const setSandboxConditions = useWorkspaceStore((s) => s.setSandboxConditions);
  const openEncyclopediaAtlasModal = useWorkspaceStore((s) => s.openEncyclopediaAtlasModal);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const pickedNodes = useMemo(() => nodes.filter((n) => selectedNodeIds.includes(n.id)), [nodes, selectedNodeIds]);
  const solventRec = useMemo(() => recommendOptimalSolvent(pickedNodes.length > 0 ? pickedNodes : nodes.slice(0, 4), {
    tempK: sandboxConditions.tempK, pressureBar: sandboxConditions.pressureBar,
    wavelengthNm: sandboxConditions.wavelengthNm, lightMode: sandboxConditions.lightMode,
  }), [pickedNodes, nodes, sandboxConditions.tempK, sandboxConditions.pressureBar, sandboxConditions.wavelengthNm, sandboxConditions.lightMode]);
  const selectedSpectator = useMemo(() => detectSelectedSpectatorSolvent(pickedNodes, solventRec.avoidSolvents), [pickedNodes, solventRec.avoidSolvents]);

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

  const attachToOpenEdge = (nodeId: string) => {
    if (!openEdgeId) return;
    useWorkspaceStore.setState((st) => ({ doc: { ...st.doc, edges: st.doc.edges.map((ed) => ed.id === openEdgeId && !(ed.solvents ?? []).some((s) => s.node_id === nodeId) ? { ...ed, solvents: [...(ed.solvents ?? []), { node_id: nodeId, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false }] } : ed) } }));
  };
  const handlePickExistingNode = (nodeId: string) => { setOpen(false); setSelectedNodeIds(Array.from(new Set([...useWorkspaceStore.getState().selectedNodeIds, nodeId]))); attachToOpenEdge(nodeId); };
  const handleSelectOrAdd = async (opt: { nameZh: string; smiles: string; solventId?: string }) => {
    setOpen(false);
    const prevSelected = useWorkspaceStore.getState().selectedNodeIds;
    const baseName = opt.nameZh.split(' ')[0];
    const existing = opt.solventId ? useWorkspaceStore.getState().doc.nodes.find((n) => { const m = identifySolventCard({ graph: n.graph, title: n.title }); return m && m.solventId === opt.solventId && (n.title.includes(baseName) || m.solventId !== 'protic_alcohol'); }) : undefined;
    if (existing) { setSelectedNodeIds(Array.from(new Set([...prevSelected, existing.id]))); attachToOpenEdge(existing.id); return; }
    await insertTemplateSmiles(opt.nameZh, opt.smiles, '溶剂卡片');
    const newId = useWorkspaceStore.getState().activeNodeId;
    if (newId) { setSelectedNodeIds(Array.from(new Set([...prevSelected, newId]))); attachToOpenEdge(newId); }
  };
  const handleClearSolvent = () => {
    setOpen(false);
    setSandboxConditions({ solvent: 'neat' });
    if (selectedSpectator) setSelectedNodeIds(useWorkspaceStore.getState().selectedNodeIds.filter((id) => id !== selectedSpectator.nodeId));
    if (openEdgeId) useWorkspaceStore.setState((st) => ({ doc: { ...st.doc, edges: st.doc.edges.map((ed) => ed.id === openEdgeId ? { ...ed, solvents: [] } : ed) } }));
  };
  const qLow = query.trim().toLowerCase();
  const twelveSlots = useMemo(() => buildTwelveSlotSolventMenu(solventRec, selectedSpectator, query), [solventRec, selectedSpectator, query]);
  const canvasChoices = useMemo(() => nodes.filter((n) => !selectedNodeIds.includes(n.id) && (!qLow || n.title.toLowerCase().includes(qLow))).slice(0, 6), [nodes, selectedNodeIds, qLow]);

  const recOpt = SOLVENT_ID_TO_OPTION.get(solventRec.solvent);

  return (
    <div ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border text-[calc(0.625rem*var(--cb-text-scale))] whitespace-nowrap transition-colors"
        style={{ borderColor: selectedSpectator ? 'var(--cb-node-border-solvent)' : 'rgb(51 65 85)', color: selectedSpectator ? 'var(--cb-node-border-solvent)' : 'rgb(226 232 240)' }}
        title={selectedSpectator ? `已选定溶剂：${selectedSpectator.nameZh}（推荐：${solventRec.label}）` : `当前溶剂：无（推荐：${solventRec.label} — ${solventRec.reason}）`}
      >
        <Droplets className="w-3 h-3 shrink-0" style={{ color: 'var(--cb-node-border-solvent)' }} />
        <span>{selectedSpectator ? (isEn ? 'Solvent·Selected' : '溶剂·已选定') : (isEn ? 'Solvent·None' : '溶剂·无')}</span>
        <ChevronDown className="w-3 h-3 opacity-75" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-72 rounded-lg border border-slate-700 bg-slate-950/95 backdrop-blur-md shadow-2xl p-2 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-200 space-y-2" onMouseDown={(e) => e.stopPropagation()}>
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && query.trim()) { e.preventDefault(); const firstSolv = twelveSlots.find((it) => it.kind === 'solvent' && it.option)?.option; void handleSelectOrAdd(firstSolv ?? { nameZh: query.trim(), smiles: query.trim() }); setQuery(''); } }} placeholder={isEn ? 'Search or enter SMILES + Enter…' : '搜索溶剂/画布物质，或输 SMILES 回车添加…'} className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 text-[calc(0.625rem*var(--cb-text-scale))] outline-none focus:border-teal-500" />
          <div className="rounded-md border border-slate-800 bg-slate-900/80 p-2 space-y-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-semibold text-[calc(0.625rem*var(--cb-text-scale))]" style={{ color: 'var(--cb-node-border-solvent)' }}><Sparkles className="w-3 h-3" />{isEn ? 'Recommended Solvent' : '推荐溶剂'}</span>
              {recOpt ? <button type="button" onClick={() => void handleSelectOrAdd(recOpt)} className="px-1.5 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] font-medium hover:brightness-110 transition" style={{ borderColor: 'var(--cb-node-border-solvent)', color: 'var(--cb-node-border-solvent)', backgroundColor: 'color-mix(in srgb, var(--cb-node-border-solvent) 12%, transparent)' }}>+ {solventRec.label}</button> : <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[calc(0.625rem*var(--cb-text-scale))]">{solventRec.label}</span>}
            </div>
            <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 leading-snug">{solventRec.reason}</p>
          </div>
          {favoriteSolvents.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-amber-400 px-0.5"><Star className="w-3 h-3 fill-amber-400" />{isEn ? 'Favorited Solvents' : '收藏夹溶剂'}</div>
              <div className="flex flex-wrap gap-1">{favoriteSolvents.map((fav) => <button key={fav.id} type="button" onClick={() => void handleSelectOrAdd(fav)} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/35 text-amber-200 text-[calc(0.625rem*var(--cb-text-scale))]" title={fav.smiles}>{isEn && fav.nameEn ? fav.nameEn : fav.nameZh}</button>)}</div>
            </div>
          )}
          {canvasChoices.length > 0 && (
            <div className="space-y-1">
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-400 px-0.5">{isEn ? 'On Canvas' : '画布已有物质（选为溶剂）'}</div>
              <div className="flex flex-wrap gap-1">{canvasChoices.map((cn) => <button key={cn.id} type="button" onClick={() => handlePickExistingNode(cn.id)} className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[calc(0.625rem*var(--cb-text-scale))] max-w-[125px] truncate">{cn.title}</button>)}</div>
            </div>
          )}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 px-0.5">
              <span className="font-semibold">{isEn ? 'Solvents (12)' : '溶剂选择（12 项）'}</span>
              <span className="text-[calc(0.5625rem*var(--cb-text-scale))] opacity-75">{isEn ? 'Effect › Safety › Cost' : '效果 › 低毒 › 价格'}</span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {twelveSlots.map((slot) => (
                <button
                  key={slot.key}
                  type="button"
                  onClick={() => {
                    if (slot.kind === 'none') handleClearSolvent();
                    else if (slot.kind === 'other') { setOpen(false); openEncyclopediaAtlasModal({ tab: 'encyclopedia', query: '' }); }
                    else if (slot.kind === 'selected') setOpen(false);
                    else if (slot.option) void handleSelectOrAdd(slot.option);
                  }}
                  className={`flex items-center justify-between gap-1 px-1.5 py-1 rounded border text-left text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${slot.kind === 'other' ? 'border-slate-800/80 bg-slate-900/40 text-slate-400 hover:text-slate-200 hover:bg-slate-800/70' : slot.isAvoid ? 'border-rose-500/40 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20' : slot.highlighted ? 'border-teal-500/60 bg-teal-500/15 hover:bg-teal-500/25 font-medium' : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:bg-slate-800'}`}
                  style={slot.highlighted && !slot.isAvoid ? { color: 'var(--cb-node-border-solvent)' } : undefined}
                  title={slot.title}
                >
                  <span className="truncate">{isEn ? slot.labelEn : slot.labelZh}</span>
                  {slot.badge && <span className="font-mono text-[calc(0.5625rem*var(--cb-text-scale))] opacity-75 shrink-0">{slot.badge}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
