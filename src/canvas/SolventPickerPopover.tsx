import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Droplets, Sparkles, Star } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { recommendOptimalSolvent } from '../kernel/propertyReactivityEngine';
import {
  COMMON_SOLVENT_CARDS,
  buildTwelveSlotSolventMenu,
  detectSelectedSpectatorSolvent,
  filterUnboundCanvasSolventChoices,
  findScopedReusableSolventNodeId,
  identifySolventCard,
} from '../data/solventDescriptors';
import { attachAndPositionSolventOnEdge } from './canvasAutoLayout';

const SOLVENT_ID_TO_OPTION = new Map(COMMON_SOLVENT_CARDS.map((s) => [s.solventId, s]));

export const SolventPickerPopover: React.FC<{ openEdgeId?: string | null }> = ({ openEdgeId }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const nodes = useWorkspaceStore((s) => s.doc.nodes);
  const edges = useWorkspaceStore((s) => s.doc.edges);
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

  const attachToOpenEdge = (nodeId: string, replaceNodeId?: string | null) => {
    if (!openEdgeId) return;
    useWorkspaceStore.setState((st) => {
      const cleanedDoc =
        replaceNodeId && replaceNodeId !== nodeId
          ? {
              ...st.doc,
              edges: st.doc.edges.map((ed) =>
                ed.id === openEdgeId
                  ? { ...ed, solvents: (ed.solvents ?? []).filter((s) => s.node_id !== replaceNodeId) }
                  : ed
              ),
            }
          : st.doc;
      return { doc: attachAndPositionSolventOnEdge(cleanedDoc, openEdgeId, nodeId) };
    });
  };
  const handlePickExistingNode = (nodeId: string) => {
    setOpen(false);
    const prevSelected = useWorkspaceStore.getState().selectedNodeIds;
    const baseSelected = selectedSpectator && selectedSpectator.nodeId !== nodeId
      ? prevSelected.filter((id) => id !== selectedSpectator.nodeId)
      : prevSelected;
    setSelectedNodeIds(Array.from(new Set([...baseSelected, nodeId])));
    attachToOpenEdge(nodeId, selectedSpectator?.nodeId);
  };
  const handleSelectOrAdd = async (opt: { nameZh: string; smiles: string; solventId?: string }) => {
    setOpen(false);
    const st = useWorkspaceStore.getState();
    const prevSelected = st.selectedNodeIds;
    const openEdge = openEdgeId ? st.doc.edges.find((ed) => ed.id === openEdgeId) : undefined;
    const openEdgeSolventNodeIds = (openEdge?.solvents ?? []).map((s) => s.node_id);
    const reusableId = findScopedReusableSolventNodeId({
      nodes: st.doc.nodes,
      selectedNodeIds: prevSelected,
      openEdgeSolventNodeIds,
      option: opt,
    });
    if (reusableId) {
      setSelectedNodeIds(Array.from(new Set([...prevSelected, reusableId])));
      attachToOpenEdge(reusableId);
      return;
    }
    const baseSelected = selectedSpectator
      ? prevSelected.filter((id) => id !== selectedSpectator.nodeId)
      : prevSelected;
    await insertTemplateSmiles(opt.nameZh, opt.smiles, '溶剂卡片');
    const newId = useWorkspaceStore.getState().activeNodeId;
    if (newId) {
      setSelectedNodeIds(Array.from(new Set([...baseSelected, newId])));
      attachToOpenEdge(newId, selectedSpectator?.nodeId);
    }
  };
  const handleClearSolvent = () => {
    setOpen(false);
    setSandboxConditions({ solvent: 'neat' });
    if (selectedSpectator) setSelectedNodeIds(useWorkspaceStore.getState().selectedNodeIds.filter((id) => id !== selectedSpectator.nodeId));
    if (openEdgeId) useWorkspaceStore.setState((st) => ({ doc: { ...st.doc, edges: st.doc.edges.map((ed) => ed.id === openEdgeId ? { ...ed, solvents: [] } : ed) } }));
  };
  const twelveSlots = useMemo(() => buildTwelveSlotSolventMenu(solventRec, selectedSpectator, query), [solventRec, selectedSpectator, query]);
  const canvasChoices = useMemo(
    () =>
      filterUnboundCanvasSolventChoices({
        nodes,
        edges,
        selectedNodeIds,
        openEdgeId,
        query,
        limit: 6,
      }),
    [nodes, edges, selectedNodeIds, openEdgeId, query]
  );

  const recOpt = SOLVENT_ID_TO_OPTION.get(solventRec.solvent);

  return (
    <div ref={rootRef} className="relative inline-flex items-center gap-1">
      <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 whitespace-nowrap">
        {isEn ? 'Solvent' : '溶剂'}
      </span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center justify-between gap-1 h-6 min-w-[68px] max-w-[120px] px-1.5 rounded bg-slate-950 hover:bg-slate-800 border font-mono text-[calc(0.6875rem*var(--cb-text-scale))] whitespace-nowrap transition-colors ${
          selectedSpectator
            ? 'cb-border-accent cb-text-accent'
            : 'border-slate-700 text-slate-400'
        }`}
        title={selectedSpectator ? `已选定溶剂：${selectedSpectator.nameZh}（推荐：${solventRec.label}）` : `当前溶剂：无（推荐：${solventRec.label} — ${solventRec.reason}）`}
      >
        <span className="truncate">
          {selectedSpectator ? selectedSpectator.nameZh : (isEn ? 'None' : '无')}
        </span>
        <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
      </button>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={isEn ? 'Solvent status and presets' : '溶剂状态与选择'}
        title={selectedSpectator ? `已选定溶剂：${selectedSpectator.nameZh} · 点击更换溶剂` : `当前溶剂：无 · 点击选择溶剂`}
        className={`inline-flex items-center justify-center w-6 h-6 rounded border transition-colors ${
          selectedSpectator
            ? 'cb-bg-accent-soft cb-border-accent-soft cb-text-accent'
            : 'bg-slate-800/80 border-slate-600/70 text-slate-300'
        }`}
      >
        <Droplets className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-72 rounded-lg border backdrop-blur-md shadow-2xl p-2 text-[calc(0.6875rem*var(--cb-text-scale))] space-y-2" style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }} onMouseDown={(e) => e.stopPropagation()}>
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && query.trim()) { e.preventDefault(); const firstSolv = twelveSlots.find((it) => it.kind === 'solvent' && it.option)?.option; void handleSelectOrAdd(firstSolv ?? { nameZh: query.trim(), smiles: query.trim() }); setQuery(''); } }} placeholder={isEn ? 'Search or enter SMILES + Enter…' : '搜索溶剂/画布物质，或输 SMILES 回车添加…'} className="w-full px-2 py-1 rounded border text-[calc(0.625rem*var(--cb-text-scale))] outline-none" style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }} />
          <div className="rounded-md border p-2 space-y-1" style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}>
            <div className="flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-semibold text-[calc(0.625rem*var(--cb-text-scale))]" style={{ color: 'var(--cb-node-border-solvent)' }}><Sparkles className="w-3 h-3" />{isEn ? 'Recommended Solvent' : '推荐溶剂'}</span>
              {recOpt ? <button type="button" onClick={() => void handleSelectOrAdd(recOpt)} className="px-1.5 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] font-medium hover:brightness-95 transition" style={{ borderColor: 'var(--cb-node-border-solvent)', color: 'var(--cb-node-border-solvent)', backgroundColor: 'color-mix(in srgb, var(--cb-node-border-solvent) 12%, var(--cb-surface))' }}>+ {solventRec.label}</button> : <span className="px-1.5 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))]" style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}>{solventRec.label}</span>}
            </div>
            <p className="text-[calc(0.625rem*var(--cb-text-scale))] leading-snug" style={{ color: 'var(--cb-ink-muted)' }}>{solventRec.reason}</p>
          </div>
          {favoriteSolvents.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold px-0.5" style={{ color: 'var(--cb-sem-thermo-fg, #b45309)' }}><Star className="w-3 h-3 fill-current" />{isEn ? 'Favorited Solvents' : '收藏夹溶剂'}</div>
              <div className="flex flex-wrap gap-1">{favoriteSolvents.map((fav) => <button key={fav.id} type="button" onClick={() => void handleSelectOrAdd(fav)} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] hover:brightness-95" style={{ backgroundColor: 'color-mix(in srgb, var(--cb-sem-thermo, #d97706) 12%, var(--cb-surface))', borderColor: 'color-mix(in srgb, var(--cb-sem-thermo, #d97706) 45%, var(--cb-border))', color: 'var(--cb-ink)' }} title={fav.smiles}>{isEn && fav.nameEn ? fav.nameEn : fav.nameZh}</button>)}</div>
            </div>
          )}
          {canvasChoices.length > 0 && (
            <div className="space-y-1">
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold px-0.5" style={{ color: 'var(--cb-ink-muted)' }}>{isEn ? 'On Canvas' : '画布已有物质（选为溶剂）'}</div>
              <div className="flex flex-wrap gap-1">{canvasChoices.map((cn) => <button key={cn.id} type="button" onClick={() => handlePickExistingNode(cn.id)} className="px-1.5 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] max-w-[125px] truncate hover:brightness-95" style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}>{cn.title}</button>)}</div>
            </div>
          )}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] px-0.5" style={{ color: 'var(--cb-ink-muted)' }}>
              <span className="font-semibold">{isEn ? 'Solvents (12)' : '溶剂选择（12 项）'}</span>
              <span className="text-[calc(0.5625rem*var(--cb-text-scale))] opacity-80">{isEn ? 'Effect › Safety › Cost' : '效果 › 低毒 › 价格'}</span>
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
                  className="flex items-center justify-between gap-1 px-1.5 py-1 rounded border text-left text-[calc(0.625rem*var(--cb-text-scale))] transition-colors hover:brightness-95"
                  style={
                    slot.kind === 'other'
                      ? { backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink-muted)' }
                      : slot.isAvoid
                        ? { backgroundColor: 'color-mix(in srgb, var(--cb-sem-danger, #dc2626) 10%, var(--cb-surface))', borderColor: 'color-mix(in srgb, var(--cb-sem-danger, #dc2626) 45%, var(--cb-border))', color: 'var(--cb-sem-danger-fg, #b91c1c)' }
                        : slot.highlighted
                          ? { backgroundColor: 'color-mix(in srgb, var(--cb-node-border-solvent) 14%, var(--cb-surface))', borderColor: 'var(--cb-node-border-solvent)', color: 'var(--cb-node-border-solvent)', fontWeight: 600 }
                          : { backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }
                  }
                  title={slot.title}
                >
                  <span className="truncate">{isEn ? slot.labelEn : slot.labelZh}</span>
                  {slot.badge && <span className="font-mono text-[calc(0.5625rem*var(--cb-text-scale))] opacity-80 shrink-0">{slot.badge}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
