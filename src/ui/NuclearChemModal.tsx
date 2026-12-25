import React, { useEffect, useMemo, useState } from 'react';
import { Atom, CheckCircle2, Flame, Layers, Plus, Radiation, Sparkles, X, AlertTriangle } from 'lucide-react';
import { elementByNum } from '../kernel/localKernel';
import {
  COMMON_RADIO_TRACERS,
  CURATED_NUCLIDES,
  NUCLEAR_REACTION_PRESETS,
  analyzeCanvasNodeNuclides,
  buildDecayChainCanvasNetwork,
  buildNuclearReactionCanvasNetwork,
  buildNuclideCanvasNode,
  computeBindingEnergyMev,
  evaluateNuclearReaction,
  formatHalfLife,
  formatNuclearTermLabel,
  formatNuclideLabel,
  getNuclideInfo,
  inferParticleKind,
  simulateMolecularDecayGraph,
  solveBatemanChain,
  traceDecayChain,
  type NuclearParticleKind,
  type NuclearTerm,
} from '../kernel/nuclearChemEngine';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

type NuclearTab = 'decay' | 'reaction' | 'segre' | 'canvas_label';

const CHAIN_COLORS = ['#c8231b', '#1446a0', '#047857', '#d97706', '#7c3aed', '#0891b2', '#be185d'];

export const NuclearChemModal: React.FC = () => {
  const showNuclearModal = useWorkspaceStore((s) => s.showNuclearModal);
  const setShowNuclearModal = useWorkspaceStore((s) => s.setShowNuclearModal);
  const ctx = useWorkspaceStore((s) => s.nuclearModalContext);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const appendReactionNetworkToCanvas = useWorkspaceStore((s) => s.appendReactionNetworkToCanvas);
  const tagAtomIsotopeOnNode = useWorkspaceStore((s) => s.tagAtomIsotopeOnNode);

  const activeNode = useMemo(
    () => doc.nodes.find((n) => n.id === (ctx?.nodeId ?? activeNodeId)) ?? null,
    [doc.nodes, ctx?.nodeId, activeNodeId]
  );

  // Initial nuclide auto-seeded from context or active canvas node
  const initialSeed = useMemo(() => {
    if (ctx?.atomicNum && ctx?.isotope) return { z: ctx.atomicNum, a: ctx.isotope };
    if (ctx?.atomicNum) {
      const match = CURATED_NUCLIDES.find((n) => n.z === ctx.atomicNum && n.mode !== 'stable')
        ?? CURATED_NUCLIDES.find((n) => n.z === ctx.atomicNum);
      if (match) return { z: match.z, a: match.a };
    }
    if (activeNode) {
      const analyzed = analyzeCanvasNodeNuclides(activeNode);
      if (analyzed.labeledAtoms.length > 0) {
        return { z: analyzed.labeledAtoms[0].z, a: analyzed.labeledAtoms[0].a };
      }
      if (analyzed.radioactiveAtoms.length > 0) {
        const rz = analyzed.radioactiveAtoms[0].z;
        const m = CURATED_NUCLIDES.find((n) => n.z === rz && n.mode !== 'stable');
        if (m) return { z: m.z, a: m.a };
      }
    }
    return { z: 92, a: 238 };
  }, [ctx?.atomicNum, ctx?.isotope, activeNode]);

  const [tab, setTab] = useState<NuclearTab>('decay');
  const [parentZ, setParentZ] = useState(initialSeed.z);
  const [parentA, setParentA] = useState(initialSeed.a);
  const [maxDecaySteps, setMaxDecaySteps] = useState(6);

  useEffect(() => {
    if (!showNuclearModal) return;
    if (ctx?.atomicNum) {
      setParentZ(initialSeed.z);
      setParentA(initialSeed.a);
      setTab(ctx.nodeId ? 'canvas_label' : 'decay');
    }
  }, [showNuclearModal, ctx?.atomicNum, ctx?.isotope, ctx?.nodeId, initialSeed.z, initialSeed.a]);

  // Tab 2: reaction balancing & Q-value
  const [rxnPresetId, setRxnPresetId] = useState(NUCLEAR_REACTION_PRESETS[2].id); // U-235 fission
  const [customReactants, setCustomReactants] = useState<NuclearTerm[]>(NUCLEAR_REACTION_PRESETS[2].reactants);
  const [customProducts, setCustomProducts] = useState<NuclearTerm[]>(NUCLEAR_REACTION_PRESETS[2].products);
  const [rxnTitle, setRxnTitle] = useState(NUCLEAR_REACTION_PRESETS[2].nameZh);
  const [rxnCategory, setRxnCategory] = useState<'decay' | 'fission' | 'fusion' | 'transmutation' | 'capture'>('fission');

  // Tab 3: Segrè hover/selected
  const [segreSel, setSegreSel] = useState<{ z: number; a: number }>({ z: 92, a: 235 });

  // Tab 4: Canvas isotope tagging
  const [selectedAtomId, setSelectedAtomId] = useState<number | null>(null);

  const decayTrace = useMemo(() => traceDecayChain(parentZ, parentA, maxDecaySteps), [parentZ, parentA, maxDecaySteps]);
  const bateman = useMemo(() => solveBatemanChain(decayTrace.chain, 64), [decayTrace.chain]);
  const rxnEval = useMemo(() => evaluateNuclearReaction(customReactants, customProducts), [customReactants, customProducts]);
  const segreInfo = useMemo(() => getNuclideInfo(segreSel.z, segreSel.a), [segreSel]);

  // Binding energy per nucleon reference curve
  const baCurve = useMemo(() => {
    const pts: Array<{ a: number; ba: number; label: string }> = [];
    const samplePairs: Array<[number, number]> = [
      [1, 2], [1, 3], [2, 4], [3, 6], [4, 9], [6, 12], [7, 14], [8, 16], [10, 20],
      [14, 28], [16, 32], [20, 40], [26, 56], [28, 62], [38, 90], [42, 99], [50, 120],
      [56, 141], [79, 197], [82, 208], [92, 235], [92, 238], [94, 239],
    ];
    for (const [z, a] of samplePairs) {
      const b = computeBindingEnergyMev(z, a);
      pts.push({ a, ba: b / a, label: formatNuclideLabel(z, a) });
    }
    return pts;
  }, []);

  if (!showNuclearModal) return null;

  const selectableNuclides = CURATED_NUCLIDES.filter((n) => n.z >= 0 && !n.particleKind);

  const handleSelectRxnPreset = (id: string) => {
    const preset = NUCLEAR_REACTION_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setRxnPresetId(id);
    setRxnTitle(preset.nameZh);
    setRxnCategory(preset.category);
    setCustomReactants(preset.reactants.map((t) => ({ ...t })));
    setCustomProducts(preset.products.map((t) => ({ ...t })));
  };

  const renderTermEditor = (
    terms: NuclearTerm[],
    setTerms: React.Dispatch<React.SetStateAction<NuclearTerm[]>>,
    sideLabel: string
  ) => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-slate-400">{sideLabel}</span>
        <button
          type="button"
          onClick={() => setTerms((prev) => [...prev, { z: 0, a: 1, coeff: 1 }])}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-slate-700 text-[10px] hover:bg-slate-800"
        >
          <Plus className="w-3 h-3" /> 添加核素/粒子
        </button>
      </div>
      {terms.map((t, idx) => (
        <div key={idx} className="flex items-center gap-1.5 text-xs">
          <input
            type="number"
            min={1}
            max={20}
            value={t.coeff}
            onChange={(e) => {
              const v = Math.max(1, Number(e.target.value) || 1);
              setTerms((prev) => prev.map((it, i) => (i === idx ? { ...it, coeff: v } : it)));
            }}
            className="w-12 px-1.5 py-1 border border-slate-700 bg-slate-950 font-mono text-center"
            title="化学/核计量系数"
          />
          <select
            value={`${t.z}:${t.a}:${t.particleKind ?? inferParticleKind(t.z, t.a) ?? ''}`}
            onChange={(e) => {
              const [zs, as, pk] = e.target.value.split(':');
              const particleKind = (pk || undefined) as NuclearParticleKind | undefined;
              setTerms((prev) => prev.map((it, i) => (i === idx ? { ...it, z: Number(zs), a: Number(as), particleKind } : it)));
            }}
            className="flex-1 px-2 py-1 border border-slate-700 bg-slate-950 font-mono"
          >
            {CURATED_NUCLIDES.map((n) => (
              <option key={`${n.z}:${n.a}:${n.particleKind ?? ''}`} value={`${n.z}:${n.a}:${n.particleKind ?? ''}`}>
                {formatNuclideLabel(n.z, n.a, n.particleKind)} (Z={n.z}, A={n.a})
              </option>
            ))}
          </select>
          <span className="text-[10px] font-mono text-slate-400 w-16 text-right">
            {formatNuclearTermLabel(t)}
          </span>
          {terms.length > 1 && (
            <button
              type="button"
              onClick={() => setTerms((prev) => prev.filter((_, i) => i !== idx))}
              className="p-1 text-slate-500 hover:cb-text-danger"
              aria-label="删除项"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ))}
    </div>
  );

  // Bateman SVG plot helpers
  const plotW = 540;
  const plotH = 190;
  const padL = 40;
  const padB = 26;
  const padT = 14;
  const padR = 14;
  const innerW = plotW - padL - padR;
  const innerH = plotH - padT - padB;

  const activeNodeAtoms = activeNode?.graph.atoms ?? [];
  const chosenAtom = activeNodeAtoms.find((a) => a.id === selectedAtomId) ?? activeNodeAtoms[0] ?? null;

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      aria-label="核化学实验室"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/50 p-3"
      onClick={() => setShowNuclearModal(false)}
    >
      <div
        className="cb-bauhaus-card w-full max-w-[1060px] max-h-[90vh] flex flex-col bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Radiation className="w-4 h-4 cb-text-warn shrink-0" />
            <h2 className="text-sm font-semibold truncate">核化学实验室</h2>
            <span className="text-[10px] font-mono px-1.5 py-0.5 border border-slate-700 text-slate-400 hidden sm:inline">
              AME2020 + Bethe–Weizsäcker SEMF · 独立核子/电荷守恒
            </span>
            {activeNode && (
              <span className="text-[10px] px-1.5 py-0.5 cb-bg-warn-soft border cb-border-warn-soft cb-text-warn truncate max-w-[180px]">
                画布联动：{activeNode.title}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowNuclearModal(false)}
            className="p-1 text-slate-400 hover:text-slate-100"
            aria-label="关闭核化学实验室"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-800 px-3 gap-1 shrink-0 overflow-x-auto">
          {([
            ['decay', '衰变链与巴特曼方程'],
            ['reaction', '核反应配平与 Q 值'],
            ['segre', '核素图与结合能曲线'],
            ['canvas_label', '画布分子同位素标记与嬗变'],
          ] as Array<[NuclearTab, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                tab === id
                  ? 'border-[var(--cb-major-accent,#c8231b)] text-[var(--cb-ink)] font-semibold'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* TAB 1: Decay chain & Bateman */}
          {tab === 'decay' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">母核核素</label>
                  <select
                    value={`${parentZ}:${parentA}`}
                    onChange={(e) => {
                      const [zs, as] = e.target.value.split(':');
                      setParentZ(Number(zs));
                      setParentA(Number(as));
                    }}
                    className="w-full px-2.5 py-1.5 border border-slate-700 bg-slate-950 text-xs font-mono"
                  >
                    {selectableNuclides.filter((n) => n.mode !== 'stable').map((n) => (
                      <option key={`${n.z}:${n.a}`} value={`${n.z}:${n.a}`}>
                        {formatNuclideLabel(n.z, n.a)} · {n.halfLifeText} · {n.category ?? n.mode}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                    <span>最大衰变步数</span>
                    <span className="font-mono">{maxDecaySteps} 步</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={14}
                    value={maxDecaySteps}
                    onChange={(e) => setMaxDecaySteps(Number(e.target.value))}
                    className="w-full accent-[var(--cb-major-accent,#c8231b)]"
                  />
                </div>

                <div className="flex flex-wrap gap-1">
                  {[[92, 238], [90, 232], [88, 226], [77, 192], [27, 60], [55, 137], [38, 90], [6, 14], [9, 18], [42, 99], [53, 131]].map(([z, a]) => (
                    <button
                      key={`${z}:${a}`}
                      type="button"
                      onClick={() => { setParentZ(z); setParentA(a); }}
                      className={`px-2 py-0.5 text-[11px] font-mono border ${
                        parentZ === z && parentA === a
                          ? 'bg-[var(--cb-sub-accent,#1446a0)] text-white border-transparent'
                          : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {formatNuclideLabel(z, a)}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const net = buildDecayChainCanvasNetwork(parentZ, parentA, maxDecaySteps);
                    appendReactionNetworkToCanvas(
                      net.nodes,
                      net.edges,
                      `已将 ${formatNuclideLabel(parentZ, parentA)} 衰变链（${net.nodes.length} 核素）写入画布`
                    );
                    setShowNuclearModal(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[var(--cb-ink,#181715)] text-[var(--cb-panel,#ffffff)] hover:opacity-90"
                >
                  <Radiation className="w-3.5 h-3.5" />
                  将衰变链写入画布
                </button>
              </div>

              <div className="lg:col-span-8 space-y-3">
                {/* Bateman SVG */}
                <div className="border border-slate-800 bg-slate-950/60 p-3">
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <span className="font-semibold">巴特曼方程解析解 · Nᵢ(t) / N₀（时间窗口 0 → {formatHalfLife(bateman.tMaxSec)}）</span>
                    <span className="font-mono cb-text-success">∑Nᵢ(t) = 1.000 严格守恒</span>
                  </div>
                  <svg viewBox={`0 0 ${plotW} ${plotH}`} className="w-full h-44">
                    <line x1={padL} y1={padT} x2={padL} y2={plotH - padB} stroke="#64748b" strokeWidth={1} />
                    <line x1={padL} y1={plotH - padB} x2={plotW - padR} y2={plotH - padB} stroke="#64748b" strokeWidth={1} />
                    {[0, 0.5, 1].map((yv) => {
                      const yy = padT + (1 - yv) * innerH;
                      return (
                        <g key={yv}>
                          <line x1={padL} y1={yy} x2={plotW - padR} y2={yy} stroke="#334155" strokeDasharray="3 3" strokeWidth={0.6} />
                          <text x={padL - 5} y={yy + 3} textAnchor="end" fontSize={9} fill="#94a3b8" fontFamily="var(--cb-font-mono)">
                            {(yv * 100).toFixed(0)}%
                          </text>
                        </g>
                      );
                    })}
                    <text x={padL} y={plotH - 8} fontSize={9} fill="#94a3b8" fontFamily="var(--cb-font-mono)">0</text>
                    <text x={plotW - padR} y={plotH - 8} textAnchor="end" fontSize={9} fill="#94a3b8" fontFamily="var(--cb-font-mono)">
                      {formatHalfLife(bateman.tMaxSec)}
                    </text>
                    {bateman.fractions.slice(0, 7).map((row, ni) => {
                      const d = row
                        .map((f, ti) => {
                          const x = padL + (ti / Math.max(1, row.length - 1)) * innerW;
                          const y = padT + (1 - Math.max(0, Math.min(1, f))) * innerH;
                          return `${ti === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                        })
                        .join(' ');
                      return <path key={ni} d={d} fill="none" stroke={CHAIN_COLORS[ni % CHAIN_COLORS.length]} strokeWidth={2} />;
                    })}
                  </svg>
                  <div className="flex flex-wrap gap-2 mt-1.5 text-[10px] font-mono">
                    {decayTrace.chain.slice(0, 7).map((nuc, ni) => (
                      <span key={`${nuc.z}:${nuc.a}:${ni}`} className="inline-flex items-center gap-1">
                        <span className="inline-block w-2.5 h-2.5" style={{ backgroundColor: CHAIN_COLORS[ni % CHAIN_COLORS.length] }} />
                        {nuc.label} ({nuc.halfLifeText})
                      </span>
                    ))}
                  </div>
                </div>

                {/* Chain steps */}
                <div className="border border-slate-800 divide-y divide-slate-800 text-xs">
                  {decayTrace.steps.map((st) => (
                    <div key={st.step} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                      <span className="font-mono">
                        #{st.step} {st.parent.label}
                        {st.absorbed.length > 0 ? ` + ${st.absorbed.map((a) => formatNuclearTermLabel(a)).join(' + ')}` : ''}{' '}
                        <span className="cb-text-warn">⟶</span> {st.daughter.label}
                        {st.emitted.length > 0 ? ` + ${st.emitted.map((e) => formatNuclearTermLabel(e)).join(' + ')}` : ''}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {st.parent.modeLabelZh} · t½ = {st.parent.halfLifeText} · Q = {st.qValueMev >= 0 ? '+' : ''}{st.qValueMev.toFixed(3)} MeV
                      </span>
                    </div>
                  ))}
                  {decayTrace.steps.length === 0 && (
                    <div className="px-3 py-3 text-slate-400">所选核素处于稳定状态，无自发衰变链。</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Nuclear Reaction & Q value */}
          {tab === 'reaction' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {NUCLEAR_REACTION_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectRxnPreset(p.id)}
                    className={`px-2 py-1 text-[11px] border ${
                      rxnPresetId === p.id
                        ? 'bg-[var(--cb-sub-accent,#1446a0)] text-white border-transparent'
                        : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {p.nameZh}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border border-slate-800 p-3 bg-slate-950/50">
                {renderTermEditor(customReactants, setCustomReactants, '反应物（入射 + 靶核）')}
                {renderTermEditor(customProducts, setCustomProducts, '生成物（产物 + 发射粒子）')}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className={`border p-2.5 ${rxnEval.conservedA && rxnEval.conservedZ ? 'cb-border-success-soft cb-bg-success-soft' : 'cb-border-danger-soft cb-bg-danger-soft'}`}>
                  <div className="text-[10px] text-slate-400">核子/电荷守恒</div>
                  <div className="font-mono font-semibold mt-0.5 flex items-center gap-1">
                    {rxnEval.conservedA && rxnEval.conservedZ ? (
                      <><CheckCircle2 className="w-3.5 h-3.5 cb-text-success" /> A:{rxnEval.sumAReactants}={rxnEval.sumAProducts} · Z:{rxnEval.sumZReactants}={rxnEval.sumZProducts}</>
                    ) : (
                      <><AlertTriangle className="w-3.5 h-3.5 cb-text-danger" /> ΔA={rxnEval.missingA} · ΔZ={rxnEval.missingZ}</>
                    )}
                  </div>
                </div>
                <div className="border border-slate-800 p-2.5 bg-slate-950/50">
                  <div className="text-[10px] text-slate-400">质量亏损 Δm (u)</div>
                  <div className="font-mono font-semibold mt-0.5">{rxnEval.massDefectU.toFixed(6)} u</div>
                </div>
                <div className="border border-slate-800 p-2.5 bg-slate-950/50">
                  <div className="text-[10px] text-slate-400">反应能 Q = Δm·c²</div>
                  <div className={`font-mono font-semibold mt-0.5 ${rxnEval.qValueMev >= 0 ? 'cb-text-success' : 'cb-text-warn'}`}>
                    {rxnEval.qValueMev >= 0 ? '+' : ''}{rxnEval.qValueMev.toFixed(3)} MeV
                  </div>
                </div>
                <div className="border border-slate-800 p-2.5 bg-slate-950/50">
                  <div className="text-[10px] text-slate-400">{rxnEval.exothermic ? '对比典型共价键 (400 kJ/mol)' : '吸能反应阈能 E_th'}</div>
                  <div className="font-mono font-semibold mt-0.5">
                    {rxnEval.exothermic
                      ? `≈ ${(rxnEval.bondEnergyRatio / 1e6).toFixed(2)}×10⁶ 倍`
                      : `${(rxnEval.thresholdMev ?? 0).toFixed(3)} MeV`}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="text-[11px] text-slate-400">
                  ΔE = {rxnEval.deltaEKjMol.toExponential(3)} kJ/mol（{rxnEval.exothermic ? '强放能核反应' : '吸能阈能核反应'}）
                </div>
                <button
                  type="button"
                  disabled={!rxnEval.conservedA || !rxnEval.conservedZ}
                  onClick={() => {
                    const net = buildNuclearReactionCanvasNetwork(customReactants, customProducts, rxnTitle, rxnCategory);
                    appendReactionNetworkToCanvas(net.nodes, net.edges, `已将核反应「${rxnTitle}」写入画布`);
                    setShowNuclearModal(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--cb-ink,#181715)] text-[var(--cb-panel,#ffffff)] disabled:opacity-40"
                >
                  <Flame className="w-3.5 h-3.5" />
                  将核反应写入画布
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: Segrè Chart & B/A Curve */}
          {tab === 'segre' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[11px] font-semibold mb-1.5">精编核素分布图（Segrè Chart: N vs Z）· 点击圆点查看并加入画布</div>
                <svg viewBox="0 0 520 260" className="w-full h-56">
                  <line x1={38} y1={14} x2={38} y2={232} stroke="#64748b" strokeWidth={1} />
                  <line x1={38} y1={232} x2={504} y2={232} stroke="#64748b" strokeWidth={1} />
                  <line x1={38} y1={232} x2={360} y2={14} stroke="#334155" strokeDasharray="3 3" strokeWidth={0.8} />
                  <text x={270} y={252} textAnchor="middle" fontSize={10} fill="#94a3b8">中子数 N = A − Z</text>
                  <text x={14} y={125} textAnchor="middle" fontSize={10} fill="#94a3b8" transform="rotate(-90 14 125)">质子数 Z</text>
                  {selectableNuclides.filter((n) => n.z > 0).map((nuc) => {
                    const nVal = nuc.a - nuc.z;
                    const cx = 38 + (nVal / 160) * 462;
                    const cy = 232 - (nuc.z / 102) * 212;
                    const col =
                      nuc.mode === 'stable'
                        ? '#181715'
                        : nuc.mode === 'alpha'
                          ? '#d97706'
                          : nuc.mode === 'beta_minus'
                            ? '#1446a0'
                            : '#c8231b';
                    const isSel = segreSel.z === nuc.z && segreSel.a === nuc.a;
                    return (
                      <circle
                        key={`${nuc.z}:${nuc.a}`}
                        cx={cx}
                        cy={cy}
                        r={isSel ? 6 : 3.8}
                        fill={col}
                        stroke={isSel ? '#facc15' : '#ffffff'}
                        strokeWidth={isSel ? 2 : 0.6}
                        className="cursor-pointer"
                        onClick={() => setSegreSel({ z: nuc.z, a: nuc.a })}
                      >
                        <title>{`${formatNuclideLabel(nuc.z, nuc.a)} · ${nuc.halfLifeText}`}</title>
                      </circle>
                    );
                  })}
                </svg>
                <div className="flex flex-wrap gap-3 text-[10px] text-slate-400 mt-1">
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#181715] inline-block border border-slate-500" />稳定</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#d97706] inline-block" />α 衰变</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#1446a0] inline-block" />β⁻ 衰变</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#c8231b] inline-block" />β⁺ / EC</span>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-3">
                <div className="border border-slate-800 p-3 bg-slate-950/60 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold font-mono">{segreInfo.label}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 border border-slate-700">{segreInfo.source}</span>
                  </div>
                  <div className="font-mono text-slate-400">Z = {segreInfo.z} · N = {segreInfo.n} · A = {segreInfo.a}</div>
                  <div className="font-mono">原子质量：{segreInfo.massU.toFixed(6)} u</div>
                  <div className="font-mono">比结合能 B/A：{segreInfo.bindingPerNucleonMev.toFixed(3)} MeV/核子</div>
                  <div>主衰变模式：{segreInfo.modeLabelZh}（半衰期 {segreInfo.halfLifeText}）</div>
                  <div className="pt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const node = buildNuclideCanvasNode(segreInfo.z, segreInfo.a);
                        appendReactionNetworkToCanvas([node], [], `已将核素 ${segreInfo.label} 加入画布`);
                        setShowNuclearModal(false);
                      }}
                      className="flex-1 px-2.5 py-1.5 text-xs font-semibold bg-[var(--cb-ink,#181715)] text-[var(--cb-panel,#ffffff)]"
                    >
                      将核素卡片加入画布
                    </button>
                    {segreInfo.mode !== 'stable' && (
                      <button
                        type="button"
                        onClick={() => { setParentZ(segreInfo.z); setParentA(segreInfo.a); setTab('decay'); }}
                        className="px-2.5 py-1.5 text-xs border border-slate-700 hover:bg-slate-800"
                      >
                        看衰变链
                      </button>
                    )}
                  </div>
                </div>

                {/* B/A curve */}
                <div className="border border-slate-800 p-3 bg-slate-950/60">
                  <div className="text-[11px] font-semibold mb-1">核素比结合能曲线 B/A（⁵⁶Fe / ⁶²Ni 峰值 ≈ 8.79 MeV）</div>
                  <svg viewBox="0 0 360 130" className="w-full h-28">
                    <line x1={28} y1={10} x2={28} y2={112} stroke="#64748b" strokeWidth={1} />
                    <line x1={28} y1={112} x2={348} y2={112} stroke="#64748b" strokeWidth={1} />
                    <path
                      d={baCurve.map((p, i) => {
                        const x = 28 + (p.a / 245) * 316;
                        const y = 112 - (p.ba / 9.5) * 96;
                        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                      }).join(' ')}
                      fill="none"
                      stroke="#1446a0"
                      strokeWidth={2}
                    />
                    {baCurve.filter((p) => ['⁴He', '¹²C', '⁵⁶Fe', '²³⁵U'].includes(p.label)).map((p) => {
                      const x = 28 + (p.a / 245) * 316;
                      const y = 112 - (p.ba / 9.5) * 96;
                      return (
                        <g key={p.label}>
                          <circle cx={x} cy={y} r={3} fill="#c8231b" />
                          <text x={x} y={y - 5} textAnchor="middle" fontSize={8.5} fill="#cbd5e1">{p.label}</text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Canvas molecular isotope labeling & decay */}
          {tab === 'canvas_label' && (
            <div className="space-y-4">
              {!activeNode ? (
                <div className="border border-slate-800 p-6 text-center text-xs text-slate-400">
                  <Layers className="w-6 h-6 mx-auto mb-2 opacity-60" />
                  请先在画布中选中一个分子卡片，即可直接为指定原子标记 ¹⁴C / ²H / ³H / ¹⁸O / ¹⁵N / ¹⁸F 等核素，或模拟分子内放射性嬗变。
                </div>
              ) : (
                <>
                  <div className="border border-slate-800 p-3 bg-slate-950/50">
                    <div className="text-xs font-semibold mb-2">选择「{activeNode.title}」中的原子进行同位素标记或嬗变：</div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeNodeAtoms.map((a) => {
                        const sym = elementByNum(a.atomic_num).symbol;
                        const active = chosenAtom?.id === a.id;
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => setSelectedAtomId(a.id)}
                            className={`px-2 py-1 text-xs font-mono border ${
                              active
                                ? 'bg-[var(--cb-sub-accent,#1446a0)] text-white border-transparent'
                                : 'border-slate-700 hover:bg-slate-800'
                            }`}
                          >
                            {a.isotope ? formatNuclideLabel(a.atomic_num, a.isotope) : sym}#{a.id}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {chosenAtom && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="border border-slate-800 p-3 space-y-2 text-xs">
                        <div className="font-semibold flex items-center gap-1.5">
                          <Atom className="w-3.5 h-3.5 cb-text-accent" />
                          快捷同位素标记（原子 #{chosenAtom.id} · {elementByNum(chosenAtom.atomic_num).symbol}）
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {COMMON_RADIO_TRACERS.filter((t) => t.z === chosenAtom.atomic_num).map((t) => (
                            <button
                              key={`${t.z}:${t.a}`}
                              type="button"
                              onClick={() => tagAtomIsotopeOnNode(activeNode.id, chosenAtom.id, t.z, t.a)}
                              className="px-2.5 py-1 border border-slate-700 hover:bg-slate-800 font-mono"
                              title={t.note}
                            >
                              标记为 {t.label}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => tagAtomIsotopeOnNode(activeNode.id, chosenAtom.id, chosenAtom.atomic_num, null)}
                            className="px-2.5 py-1 border border-slate-700 text-slate-400 hover:bg-slate-800"
                          >
                            恢复天然丰度
                          </button>
                        </div>
                        <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-1.5">
                          {COMMON_RADIO_TRACERS.slice(0, 6).map((t) => (
                            <button
                              key={`quick-${t.z}:${t.a}`}
                              type="button"
                              onClick={() => tagAtomIsotopeOnNode(activeNode.id, 'all_matching', t.z, t.a)}
                              className="px-2 py-0.5 text-[10px] border border-slate-800 text-slate-400 hover:bg-slate-800 font-mono"
                            >
                              全部 {elementByNum(t.z).symbol}→{t.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="border border-slate-800 p-3 space-y-2 text-xs">
                        <div className="font-semibold flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 cb-text-warn" />
                          分子内放射性嬗变写回画布
                        </div>
                        <p className="text-[11px] text-slate-400">
                          当原子被标记为放射性核素（如 ¹⁴C、³H、³²P、³⁵S、¹³¹I、¹⁸F）时，可一键模拟其在分子骨架上的放射性衰变并生成子体分子与发射粒子节点。
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            const sim = simulateMolecularDecayGraph(activeNode, chosenAtom.id);
                            if (!sim) return;
                            appendReactionNetworkToCanvas(
                              [sim.daughterNode, ...sim.emittedNodes, ...sim.absorbedNodes],
                              [sim.edge],
                              `已模拟 ${sim.modeLabel} 分子嬗变（Q = ${sim.qValueMev >= 0 ? '+' : ''}${sim.qValueMev.toFixed(2)} MeV）并写入画布`
                            );
                            setShowNuclearModal(false);
                          }}
                          disabled={!simulateMolecularDecayGraph(activeNode, chosenAtom.id)}
                          className="w-full px-3 py-2 font-semibold bg-[var(--cb-ink,#181715)] text-[var(--cb-panel,#ffffff)] disabled:opacity-40"
                        >
                          {(() => {
                            const sim = simulateMolecularDecayGraph(activeNode, chosenAtom.id);
                            return sim
                              ? `模拟 ${sim.modeLabel} 嬗变（Q = +${sim.qValueMev.toFixed(2)} MeV）并写入画布`
                              : '当前选中原子为稳定核素（请先标记为放射性核素）';
                          })()}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
