import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Compass, Play, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import { Molecule } from 'openchemlib';
import { tr } from '../i18n/ui';
import {
  type WasmAdcrExploreResult,
  type WasmAdcrNetworkEdge,
  type WasmAdcrNetworkNode,
} from '../kernel/chemCoreWasm';
import { isTauriRuntime, runAdcrExploreBridge } from '../kernel/kernelBridge';
import { analyzeGraphLocal } from '../kernel/localKernel';
import { resolveStructureNameSync } from '../services/structureNamingService';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { CanvasNode, ChemGraph } from '../kernel/types';

interface AdcrPreset {
  id: string;
  labelZh: string;
  labelEn: string;
  smiles: string;
  tempK: number;
  cutoffKj: number;
}

const ADCR_PRESETS: AdcrPreset[] = [
  {
    id: 'acetone_nh3',
    labelZh: '丙酮 + 氨',
    labelEn: 'Acetone + NH3',
    smiles: 'CC(=O)C.N',
    tempK: 298.15,
    cutoffKj: 220,
  },
  {
    id: 'etbr_oh',
    labelZh: '溴乙烷 + OH⁻',
    labelEn: 'Bromoethane + OH-',
    smiles: 'CCBr.[OH-]',
    tempK: 298.15,
    cutoffKj: 240,
  },
  {
    id: 'acoh_nh3',
    labelZh: '乙酸 + 氨',
    labelEn: 'Acetic acid + NH3',
    smiles: 'CC(=O)O.N',
    tempK: 298.15,
    cutoffKj: 220,
  },
  {
    id: 'da_model',
    labelZh: '丁二烯 + 乙烯',
    labelEn: 'Butadiene + Ethylene',
    smiles: 'C=CC=C.C=C',
    tempK: 393.15,
    cutoffKj: 220,
  },
];

function splitSmilesReactants(raw: string): ChemGraph[] {
  const parts = raw
    .split(/[.+,\s;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const graphs: ChemGraph[] = [];
  parts.forEach((smi, i) => {
    try {
      const m = Molecule.fromSmiles(smi);
      m.ensureHelperArrays(Molecule.cHelperRings);
      if (m.getAllAtoms() === 0) return;
      const atoms: ChemGraph['atoms'] = [];
      for (let ai = 0; ai < m.getAllAtoms(); ai++) {
        atoms.push({
          id: ai + 1,
          atomic_num: m.getAtomicNo(ai),
          formal_charge: m.getAtomCharge(ai),
          lone_pairs: 0,
          radical_electrons: m.getAtomRadical(ai) ? 1 : 0,
          implicit_h: m.getImplicitHydrogens(ai),
          isotope: null,
          pos_2d: [m.getAtomX(ai) * 40, m.getAtomY(ai) * 40],
          pos_3d: null,
        });
      }
      const bonds: ChemGraph['bonds'] = [];
      for (let bi = 0; bi < m.getAllBonds(); bi++) {
        const ord = m.getBondOrder(bi);
        bonds.push({
          id: bi + 1,
          from: m.getBondAtom(0, bi) + 1,
          to: m.getBondAtom(1, bi) + 1,
          order: (ord === 3 ? 3 : ord === 2 ? 2 : 1) as 1 | 2 | 3,
          stereo: 'None',
        });
      }
      const rawG: ChemGraph = {
        id: `adcr-r${i + 1}`,
        revision: 1,
        atoms,
        bonds,
        overlays: {
          partial_charges: [],
          charge_source: 'GasteigerL1',
          fukui_nucleophilic: null,
          fukui_electrophilic: null,
          hbd_atoms: [],
          hba_atoms: [],
          diagnostics: [],
        },
      };
      graphs.push(analyzeGraphLocal(rawG, true).graph);
    } catch {
      // skip invalid token
    }
  });
  return graphs;
}

export const AdcrModal: React.FC = () => {
  const locale = useWorkspaceStore((s) => s.locale);
  const setShowAdcrModal = useWorkspaceStore((s) => s.setShowAdcrModal);
  const doc = useWorkspaceStore((s) => s.doc);
  const selectedNodeIds = useWorkspaceStore((s) => s.selectedNodeIds);
  const appendReactionNetworkToCanvas = useWorkspaceStore((s) => s.appendReactionNetworkToCanvas);
  const flashStatusLight = useWorkspaceStore((s) => s.flashStatusLight);

  const [sourceMode, setSourceMode] = useState<'canvas' | 'smiles'>(() =>
    selectedNodeIds.length > 0 ? 'canvas' : 'smiles'
  );
  const [smilesInput, setSmilesInput] = useState('CC(=O)C.N');
  const [maxSteps, setMaxSteps] = useState(2);
  const [energyCutoffKj, setEnergyCutoffKj] = useState(220);
  const [tempK, setTempK] = useState(298.15);
  const [maxPaths, setMaxPaths] = useState(12);
  const [pinnedAtomIds, setPinnedAtomIds] = useState<number[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WasmAdcrExploreResult | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const canvasReactantNodes = useMemo(
    () =>
      doc.nodes.filter(
        (n) =>
          selectedNodeIds.includes(n.id) &&
          n.graph.atoms.some((a) => a.atomic_num > 0)
      ),
    [doc.nodes, selectedNodeIds]
  );

  const runExplore = useCallback(async () => {
    setError(null);
    const reactants =
      sourceMode === 'canvas' && canvasReactantNodes.length > 0
        ? canvasReactantNodes.map((n) => n.graph)
        : splitSmilesReactants(smilesInput);
    if (reactants.length === 0) {
      setError(
        tr(
          locale,
          '请至少选中 1 个画布分子，或输入有效的 SMILES（多组分用 . 分隔）。',
          'Select at least one canvas molecule or enter valid SMILES (dot-separated).'
        )
      );
      return;
    }
    setRunning(true);
    try {
      const res = await runAdcrExploreBridge({
        reactants,
        activeAtomIds: pinnedAtomIds,
        maxSteps,
        energyCutoffKj,
        tempK,
        maxPaths,
      });
      setResult(res);
      setSelectedEdgeId(res.edges[0]?.id ?? null);
      setSelectedNodeId(res.nodes[1]?.id ?? res.nodes[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }, [sourceMode, canvasReactantNodes, smilesInput, pinnedAtomIds, maxSteps, energyCutoffKj, tempK, maxPaths, locale]);

  useEffect(() => {
    void runExplore();
    // run once on open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedEdge: WasmAdcrNetworkEdge | null = useMemo(() => {
    if (!result) return null;
    return result.edges.find((e) => e.id === selectedEdgeId) ?? result.edges[0] ?? null;
  }, [result, selectedEdgeId]);

  const selectedNetNode: WasmAdcrNetworkNode | null = useMemo(() => {
    if (!result) return null;
    return result.nodes.find((n) => n.id === selectedNodeId) ?? result.nodes[0] ?? null;
  }, [result, selectedNodeId]);

  const layout = useMemo(() => {
    if (!result) return { nodePos: new Map<string, { x: number; y: number }>(), width: 520, height: 210 };
    const byDepth = new Map<number, WasmAdcrNetworkNode[]>();
    for (const nd of result.nodes) {
      const list = byDepth.get(nd.depth) ?? [];
      list.push(nd);
      byDepth.set(nd.depth, list);
    }
    const maxDepth = Math.max(0, ...byDepth.keys());
    const maxPerCol = Math.max(1, ...Array.from(byDepth.values()).map((l) => l.length));
    const width = Math.max(460, (maxDepth + 1) * 165 + 40);
    const height = Math.max(190, maxPerCol * 64 + 36);
    const nodePos = new Map<string, { x: number; y: number }>();
    for (const [d, list] of byDepth.entries()) {
      const x = maxDepth === 0 ? width / 2 : 76 + (d / maxDepth) * (width - 152);
      list.forEach((nd, i) => {
        const y = ((i + 1) / (list.length + 1)) * height;
        nodePos.set(nd.id, { x, y });
      });
    }
    return { nodePos, width, height };
  }, [result]);

  const toggleAtomPin = (atomId: number) => {
    setPinnedAtomIds((prev) =>
      prev.includes(atomId) ? prev.filter((id) => id !== atomId) : [...prev, atomId]
    );
  };

  const pushNodeToCanvas = (nd: WasmAdcrNetworkNode) => {
    const resolved = resolveStructureNameSync(nd.graph);
    const title = resolved.nameZh || resolved.nameEn || nd.smiles;
    const node: CanvasNode = {
      id: `adcr-node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      iupac_en: resolved.nameEn && resolved.nameEn !== title ? resolved.nameEn : undefined,
      x: 180 + Math.random() * 60,
      y: 160 + Math.random() * 60,
      graph: nd.graph,
      notes: `ADCR (MD/CD) · depth=${nd.depth} · ΔE=${nd.relEnergyKj.toFixed(1)} kJ/mol · SMILES: ${nd.smiles}`,
    };
    appendReactionNetworkToCanvas(
      [node],
      [],
      tr(locale, `已写入画布：${title}`, `Added to canvas: ${title}`)
    );
    flashStatusLight('success', tr(locale, `已写入画布：${title}`, `Added to canvas: ${title}`));
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-3"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.58)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) setShowAdcrModal(false);
      }}
    >
      <div
        className="cb-bauhaus-card w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl border"
        style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
      >
        {/* Header */}
        <div
          className="px-4 py-2.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Compass className="w-4 h-4 cb-text-accent shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--cb-ink)] truncate">
                {tr(locale, 'ADCR 反应自动设计（MD/CD 坐标驱动）', 'ADCR Automated Reaction Design (MD/CD)')}
              </div>
              <div className="text-[11px] text-[var(--cb-ink-muted)] truncate">
                {tr(
                  locale,
                  `仿南大李书华团队 ADCR 思想 · 纯 Rust 单一事实来源 (${isTauriRuntime() ? 'Tauri 原生' : 'WASM'}) · SCC-EHT Fukui 活性位点排序`,
                  `MD/CD reaction network exploration · Pure Rust (${isTauriRuntime() ? 'Native IPC' : 'WASM'}) · SCC-EHT Fukui active atoms`
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAdcrModal(false)}
            className="p-1.5 rounded border cb-btn-secondary"
            aria-label={tr(locale, '关闭', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          {/* Controls */}
          <div
            className="p-2.5 rounded border space-y-2"
            style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="cb-seg-group flex">
                <button
                  type="button"
                  onClick={() => setSourceMode('canvas')}
                  className={`px-2 py-1 ${sourceMode === 'canvas' ? 'cb-seg-active' : 'cb-seg-item'}`}
                >
                  {tr(locale, `画布已选 (${canvasReactantNodes.length})`, `Canvas (${canvasReactantNodes.length})`)}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('smiles')}
                  className={`px-2 py-1 ${sourceMode === 'smiles' ? 'cb-seg-active' : 'cb-seg-item'}`}
                >
                  SMILES
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {ADCR_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSourceMode('smiles');
                      setSmilesInput(p.smiles);
                      setTempK(p.tempK);
                      setEnergyCutoffKj(p.cutoffKj);
                      setPinnedAtomIds([]);
                    }}
                    className="px-2 py-0.5 rounded border cb-btn-secondary text-[11px]"
                  >
                    {tr(locale, p.labelZh, p.labelEn)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
              <div className="md:col-span-5">
                <label className="block text-[10px] text-[var(--cb-ink-muted)] mb-0.5">
                  {sourceMode === 'canvas'
                    ? tr(locale, '当前已选画布分子', 'Selected canvas reactants')
                    : tr(locale, '反应物 SMILES（多组分用 . 分隔）', 'Reactant SMILES (dot-separated)')}
                </label>
                {sourceMode === 'canvas' ? (
                  <div
                    className="px-2 py-1.5 rounded border text-[11px] truncate text-[var(--cb-ink)]"
                    style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
                  >
                    {canvasReactantNodes.length > 0
                      ? canvasReactantNodes.map((n) => n.title).join(' + ')
                      : tr(locale, '未选中画布卡片（将回退 SMILES 输入）', 'No canvas card selected (fallback to SMILES)')}
                  </div>
                ) : (
                  <input
                    value={smilesInput}
                    onChange={(e) => setSmilesInput(e.target.value)}
                    className="w-full px-2 py-1.5 rounded border font-mono text-[11px] text-[var(--cb-ink)]"
                    style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
                    placeholder="CC(=O)C.N"
                  />
                )}
              </div>
              <div className="md:col-span-2">
                <label className="block text-[10px] text-[var(--cb-ink-muted)] mb-0.5">
                  {tr(locale, '步数 (maxSteps)', 'Steps')}
                </label>
                <select
                  value={maxSteps}
                  onChange={(e) => setMaxSteps(Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded border text-[11px] text-[var(--cb-ink)]"
                  style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
                >
                  <option value={1}>1 {tr(locale, '步', 'step')}</option>
                  <option value={2}>2 {tr(locale, '步', 'steps')}</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-[10px] text-[var(--cb-ink-muted)] mb-0.5">
                  {tr(locale, '能垒截断 (kJ/mol)', 'Cutoff (kJ/mol)')}
                </label>
                <input
                  type="number"
                  min={80}
                  max={360}
                  step={10}
                  value={energyCutoffKj}
                  onChange={(e) => setEnergyCutoffKj(Number(e.target.value) || 220)}
                  className="w-full px-2 py-1.5 rounded border font-mono text-[11px] text-[var(--cb-ink)]"
                  style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
                />
              </div>
              <div className="md:col-span-1">
                <label className="block text-[10px] text-[var(--cb-ink-muted)] mb-0.5">T (K)</label>
                <input
                  type="number"
                  min={150}
                  max={1500}
                  step={25}
                  value={tempK}
                  onChange={(e) => setTempK(Number(e.target.value) || 298.15)}
                  className="w-full px-1.5 py-1.5 rounded border font-mono text-[11px] text-[var(--cb-ink)]"
                  style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
                />
              </div>
              <div className="md:col-span-1">
                <label className="block text-[10px] text-[var(--cb-ink-muted)] mb-0.5">
                  {tr(locale, '路径', 'Paths')}
                </label>
                <input
                  type="number"
                  min={4}
                  max={24}
                  value={maxPaths}
                  onChange={(e) => setMaxPaths(Number(e.target.value) || 12)}
                  className="w-full px-1.5 py-1.5 rounded border font-mono text-[11px] text-[var(--cb-ink)]"
                  style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
                />
              </div>
              <div className="md:col-span-1 flex justify-end">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => void runExplore()}
                  className="w-full px-2 py-1.5 rounded border cb-block-active font-semibold inline-flex items-center justify-center gap-1"
                >
                  {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  {tr(locale, '探索', 'Run')}
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div
              className="px-3 py-2 rounded border cb-text-danger text-[11px]"
              style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
            >
              {error}
            </div>
          )}

          {result && (
            <>
              {/* Summary + Parametric family banner */}
              <div
                className="px-3 py-2 rounded border space-y-1"
                style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--cb-ink)] inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 cb-text-accent" />
                    {result.summaryZh}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--cb-ink-muted)]">
                    MD kicks: {result.mdPerturbationsApplied} · {result.tempK.toFixed(1)} K
                  </span>
                </div>
                {result.parametricFamilyNote && (
                  <div className="text-[11px] cb-text-warn">{result.parametricFamilyNote}</div>
                )}
              </div>

              {/* Active Atoms Chips */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[var(--cb-ink)]">
                    {tr(locale, '活性原子筛选（点击固定并重跑）', 'Active Atom Selection (click to pin & rerun)')}
                  </span>
                  {pinnedAtomIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPinnedAtomIds([])}
                      className="cb-text-accent hover:underline"
                    >
                      {tr(locale, '清除固定', 'Clear pins')}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {result.activeAtoms.map((a) => {
                    const pinned = pinnedAtomIds.includes(a.atomId);
                    return (
                      <button
                        key={`adcr-a-${a.atomId}`}
                        type="button"
                        onClick={() => toggleAtomPin(a.atomId)}
                        title={a.reason}
                        style={pinned ? undefined : { backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
                        className={`px-2 py-0.5 rounded border font-mono text-[11px] transition-colors ${
                          pinned ? 'cb-block-active font-semibold' : 'text-[var(--cb-ink)] hover:opacity-90'
                        }`}
                      >
                        {a.element}#{a.atomId} ({a.score.toFixed(1)})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Network SVG + CD Energy Profile */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                {/* Network Graph */}
                <div
                  className="lg:col-span-7 rounded border p-2 flex flex-col gap-1.5"
                  style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
                >
                  <div className="text-[11px] font-semibold text-[var(--cb-ink)]">
                    {tr(locale, '反应网络拓扑图（点击节点或箭头查看详情）', 'Reaction Network Graph (click node or edge)')}
                  </div>
                  <div className="overflow-x-auto">
                    <svg viewBox={`0 0 ${layout.width} ${layout.height}`} className="w-full min-h-[190px]">
                      <defs>
                        <marker id="adcr-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                          <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--cb-accent)" />
                        </marker>
                      </defs>
                      {result.edges.map((e) => {
                        const p1 = layout.nodePos.get(e.fromNodeId);
                        const p2 = layout.nodePos.get(e.toNodeId);
                        if (!p1 || !p2) return null;
                        const active = selectedEdge?.id === e.id;
                        const mx = (p1.x + p2.x) / 2;
                        const my = (p1.y + p2.y) / 2 - 6;
                        return (
                          <g key={e.id} className="cursor-pointer" onClick={() => setSelectedEdgeId(e.id)}>
                            <line
                              x1={p1.x + 48}
                              y1={p1.y}
                              x2={p2.x - 48}
                              y2={p2.y}
                              stroke={active ? 'var(--cb-accent)' : 'var(--cb-border)'}
                              strokeWidth={active ? 2.4 : 1.5}
                              markerEnd="url(#adcr-arrow)"
                            />
                            <text
                              x={mx}
                              y={my}
                              textAnchor="middle"
                              fontSize="9"
                              fontFamily="monospace"
                              fill={active ? 'var(--cb-accent)' : 'var(--cb-ink-muted)'}
                              fontWeight={active ? 700 : 500}
                            >
                              ‡{e.barrierKj.toFixed(0)} kJ
                            </text>
                          </g>
                        );
                      })}
                      {result.nodes.map((nd) => {
                        const p = layout.nodePos.get(nd.id);
                        if (!p) return null;
                        const active = selectedNetNode?.id === nd.id;
                        const stroke =
                          nd.kind === 'reactant'
                            ? 'var(--cb-accent)'
                            : nd.kind === 'product'
                              ? 'var(--cb-success)'
                              : 'var(--cb-warn)';
                        return (
                          <g key={nd.id} className="cursor-pointer" onClick={() => setSelectedNodeId(nd.id)}>
                            <rect
                              x={p.x - 48}
                              y={p.y - 20}
                              width={96}
                              height={40}
                              rx={6}
                              fill="var(--cb-surface)"
                              stroke={stroke}
                              strokeWidth={active ? 2.5 : 1.4}
                            />
                            <text x={p.x} y={p.y - 4} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--cb-ink)">
                              {nd.label.slice(0, 12)}
                            </text>
                            <text x={p.x} y={p.y + 10} textAnchor="middle" fontSize="8.5" fontFamily="monospace" fill="var(--cb-ink-muted)">
                              ΔE {nd.relEnergyKj >= 0 ? '+' : ''}{nd.relEnergyKj.toFixed(0)} kJ
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>

                {/* 8-point CD Energy Profile */}
                <div
                  className="lg:col-span-5 rounded border p-2 flex flex-col gap-1.5"
                  style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
                >
                  <div className="text-[11px] font-semibold text-[var(--cb-ink)]">
                    {tr(locale, '坐标驱动 (CD) 8 点势能剖面', '8-Point Coordinate Driving (CD) Profile')}
                  </div>
                  {selectedEdge && selectedEdge.energyProfileKj.length >= 2 ? (() => {
                    const prof = selectedEdge.energyProfileKj;
                    const minE = Math.min(0, ...prof) - 12;
                    const maxE = Math.max(20, ...prof) + 18;
                    const span = Math.max(20, maxE - minE);
                    const w = 320;
                    const h = 155;
                    const pl = 38;
                    const pr = 14;
                    const pt = 14;
                    const pb = 22;
                    const xOf = (i: number) => pl + (i / (prof.length - 1)) * (w - pl - pr);
                    const yOf = (e: number) => pt + ((maxE - e) / span) * (h - pt - pb);
                    const dPath = prof
                      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`)
                      .join(' ');
                    const tsIdx = prof.reduce((bi, v, i) => (v > prof[bi] ? i : bi), 0);
                    return (
                      <div className="space-y-1">
                        <div className="text-[11px] text-[var(--cb-ink-muted)] truncate">{selectedEdge.label}</div>
                        <svg viewBox={`0 0 ${w} ${h}`} className="w-full">
                          <line x1={pl} y1={pt} x2={pl} y2={h - pb} stroke="var(--cb-border)" strokeWidth="1" />
                          <line x1={pl} y1={yOf(0)} x2={w - pr} y2={yOf(0)} stroke="var(--cb-border)" strokeDasharray="3 3" strokeWidth="0.9" />
                          <path d={dPath} fill="none" stroke="var(--cb-accent)" strokeWidth="2.2" />
                          {prof.map((v, i) => (
                            <circle
                              key={`pt-${i}`}
                              cx={xOf(i)}
                              cy={yOf(v)}
                              r={i === tsIdx ? 4.2 : 2.8}
                              fill={i === tsIdx ? 'var(--cb-danger)' : 'var(--cb-surface)'}
                              stroke={i === tsIdx ? 'var(--cb-danger)' : 'var(--cb-accent)'}
                              strokeWidth="1.4"
                            />
                          ))}
                          <text x={xOf(tsIdx)} y={yOf(prof[tsIdx]) - 7} textAnchor="middle" fontSize="9" fontFamily="monospace" fill="var(--cb-danger)" fontWeight="700">
                            TS {selectedEdge.barrierKj.toFixed(1)}
                          </text>
                          <text x={pl - 4} y={yOf(0) + 3} textAnchor="end" fontSize="8" fontFamily="monospace" fill="var(--cb-ink-muted)">0</text>
                          <text x={pl - 4} y={pt + 4} textAnchor="end" fontSize="8" fontFamily="monospace" fill="var(--cb-ink-muted)">{maxE.toFixed(0)}</text>
                          <text x={(pl + w - pr) / 2} y={h - 5} textAnchor="middle" fontSize="8.5" fontFamily="monospace" fill="var(--cb-ink-muted)">
                            s ∈ [0, 1] · ΔE = {selectedEdge.deltaEKj >= 0 ? '+' : ''}{selectedEdge.deltaEKj.toFixed(1)} kJ/mol
                          </text>
                        </svg>
                      </div>
                    );
                  })() : (
                    <div className="text-[11px] text-[var(--cb-ink-muted)] py-8 text-center">
                      {tr(locale, '暂无可绘制的 CD 通道', 'No CD pathway available')}
                    </div>
                  )}
                </div>
              </div>

              {/* Selected Node Push-to-Canvas Bar */}
              {selectedNetNode && (
                <div
                  className="px-3 py-2 rounded border flex flex-wrap items-center justify-between gap-2"
                  style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-[var(--cb-ink)]">
                      {selectedNetNode.label} · ΔE = {selectedNetNode.relEnergyKj >= 0 ? '+' : ''}
                      {selectedNetNode.relEnergyKj.toFixed(1)} kJ/mol
                    </div>
                    <div className="font-mono text-[11px] text-[var(--cb-ink-muted)] truncate">
                      {selectedNetNode.smiles}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => pushNodeToCanvas(selectedNetNode)}
                    className="px-2.5 py-1.5 rounded border cb-block-active font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {tr(locale, '写入画布', 'Push to Canvas')}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
