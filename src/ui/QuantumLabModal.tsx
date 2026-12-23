import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Atom, Gem, Layers, Orbit, Plus, Waves, X } from 'lucide-react';
import { buildCftComplexNode } from '../kernel/canvasToolBridge';
import { METAL_IONS, SPECTROCHEMICAL_LIGANDS, computeCftAnalysis, type ComplexGeometry } from '../kernel/inorganicCftEngine';
import { computeHrmsIsotopePattern } from '../kernel/experimentalSpecEngine';
import { predictSpectroscopy } from '../kernel/spectroscopyEngine';
import {
  ACID_PRESETS,
  computeThermoKinetics,
  simulateTitrationCurve,
} from '../kernel/physChemEngine';
import {
  HYDROGEN_ORBITALS,
  analyzeHybridizationVsepr,
  computeRadialDistribution,
  evalHydrogenEnergyEv,
  evalHydrogenPsi,
  solveHuckelMO,
} from '../kernel/quantumEngine';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

type LabTab = 'mo' | 'hybrid' | 'schrodinger' | 'spectroscopy' | 'cft' | 'physchem';

export const QuantumLabModal: React.FC = () => {
  const showQuantumModal = useWorkspaceStore((s) => s.showQuantumModal);
  const setShowQuantumModal = useWorkspaceStore((s) => s.setShowQuantumModal);
  const quantumLabInitialTab = useWorkspaceStore((s) => s.quantumLabInitialTab);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const orbitalOverlayMode = useWorkspaceStore((s) => s.orbitalOverlay3D);
  const setOrbitalOverlay3D = useWorkspaceStore((s) => s.setOrbitalOverlay3D);
  const show3DDrawer = useWorkspaceStore((s) => s.show3DDrawer);
  const toggle3DDrawer = useWorkspaceStore((s) => s.toggle3DDrawer);
  const appendReactionNetworkToCanvas = useWorkspaceStore((s) => s.appendReactionNetworkToCanvas);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const [tab, setTab] = useState<LabTab>('mo');
  useEffect(() => {
    if (showQuantumModal && quantumLabInitialTab) {
      setTab(quantumLabInitialTab);
    }
  }, [showQuantumModal, quantumLabInitialTab]);
  const [selectedOrbId, setSelectedOrbId] = useState('2pz');
  const [nuclearZ, setNuclearZ] = useState(1);

  // PhysChem states
  const [deltaHKj, setDeltaHKj] = useState(-45);
  const [deltaSJ, setDeltaSJ] = useState(-110);
  const [eaKj, setEaKj] = useState(75);
  const [thermoTempK, setThermoTempK] = useState(298);
  const [acidId, setAcidId] = useState('h3po4');
  const [metalId, setMetalId] = useState('fe2');
  const [ligandId, setLigandId] = useState('h2o');
  const [cftGeom, setCftGeom] = useState<ComplexGeometry>('octahedral');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const huckel = useMemo(
    () => (activeNode ? solveHuckelMO(activeNode.graph) : null),
    [activeNode]
  );

  const hybridList = useMemo(
    () => (activeNode ? analyzeHybridizationVsepr(activeNode.graph) : []),
    [activeNode]
  );

  const orbSpec = HYDROGEN_ORBITALS.find((o) => o.id === selectedOrbId) ?? HYDROGEN_ORBITALS[2];
  const radialData = useMemo(
    () => computeRadialDistribution(orbSpec.n, orbSpec.l, nuclearZ, orbSpec.n === 1 ? 8 : orbSpec.n === 2 ? 16 : 26, 150),
    [orbSpec, nuclearZ]
  );

  const thermo = useMemo(
    () =>
      computeThermoKinetics({
        deltaHKj,
        deltaSJ,
        eaKj,
        preExpA: 1e13,
        tempK: thermoTempK,
      }),
    [deltaHKj, deltaSJ, eaKj, thermoTempK]
  );

  const acidPreset = ACID_PRESETS.find((a) => a.id === acidId) ?? ACID_PRESETS[3];
  const titration = useMemo(() => simulateTitrationCurve(acidPreset, 0.1, 25, 0.1), [acidPreset]);
  const spec = useMemo(() => (activeNode ? predictSpectroscopy(activeNode.graph) : null), [activeNode]);
  const hrmsSummary = useMemo(
    () => (activeNode ? computeHrmsIsotopePattern(activeNode.graph, 'M+H') : null),
    [activeNode]
  );
  const metalSpec = METAL_IONS.find((m) => m.id === metalId) ?? METAL_IONS[4];
  const ligandSpec = SPECTROCHEMICAL_LIGANDS.find((l) => l.id === ligandId) ?? SPECTROCHEMICAL_LIGANDS[4];
  const cft = useMemo(() => computeCftAnalysis(metalSpec, ligandSpec, cftGeom), [metalSpec, ligandSpec, cftGeom]);

  // Draw exact 2D Schrödinger wavefunction cross-section ψ(x, 0, z) on canvas
  useEffect(() => {
    if (!showQuantumModal || tab !== 'schrodinger') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 240;
    canvas.width = size;
    canvas.height = size;
    const img = ctx.createImageData(size, size);
    const range = orbSpec.n === 1 ? 6 : orbSpec.n === 2 ? 14 : 24;

    const vals = new Float64Array(size * size);
    let maxAbs = 1e-12;
    for (let py = 0; py < size; py++) {
      const z = range * (1 - (2 * py) / (size - 1));
      for (let px = 0; px < size; px++) {
        const x = range * ((2 * px) / (size - 1) - 1);
        const psi = evalHydrogenPsi(orbSpec.n, orbSpec.l, orbSpec.m, x, 0, z, nuclearZ);
        vals[py * size + px] = psi;
        if (Math.abs(psi) > maxAbs) maxAbs = Math.abs(psi);
      }
    }

    for (let i = 0; i < size * size; i++) {
      const v = vals[i] / maxAbs;
      // Nonlinear gamma to clearly reveal outer lobes & nodal surfaces
      const mag = Math.pow(Math.abs(v), 0.55);
      const idx = i * 4;
      if (v >= 0) {
        // Positive phase: Sky Blue (#38bdf8)
        img.data[idx] = Math.round(15 + 41 * mag);
        img.data[idx + 1] = Math.round(23 + 175 * mag);
        img.data[idx + 2] = Math.round(42 + 213 * mag);
      } else {
        // Negative phase: Rose Red (#fb7185)
        img.data[idx] = Math.round(15 + 236 * mag);
        img.data[idx + 1] = Math.round(23 + 88 * mag);
        img.data[idx + 2] = Math.round(42 + 95 * mag);
      }
      img.data[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);

    // Draw axes crosshairs
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.stroke();
  }, [showQuantumModal, tab, orbSpec, nuclearZ]);

  useEffect(() => {
    if (!showQuantumModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowQuantumModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQuantumModal, setShowQuantumModal]);

  if (!showQuantumModal) return null;

  const activate3DOrbital = (mode: 'homo' | 'lumo' | 'none') => {
    setOrbitalOverlay3D(mode);
    if (mode !== 'none' && !show3DDrawer) {
      toggle3DDrawer();
    }
  };

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setShowQuantumModal(false);
      }}
    >
      <div className="w-full max-w-5xl max-h-[90vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-900/95">
          <div className="flex items-center gap-2">
            <Orbit className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              量子与波谱计算
            </h2>
            {activeNode && (
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-300">
                当前分子：{activeNode.title}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowQuantumModal(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 pt-2 border-b border-slate-800 flex flex-wrap gap-1 bg-slate-950/60">
          {(
            [
              { id: 'mo', label: '分子轨道与前线轨道 (HMO / FMO)', icon: <Orbit className="w-3.5 h-3.5" /> },
              { id: 'hybrid', label: '杂化理论与 VSEPR', icon: <Layers className="w-3.5 h-3.5" /> },
              { id: 'schrodinger', label: '薛定谔方程与氢原子轨道 ψ', icon: <Atom className="w-3.5 h-3.5" /> },
              { id: 'spectroscopy', label: '有机波谱 (IR / ¹H / ¹³C NMR)', icon: <Waves className="w-3.5 h-3.5" /> },
              { id: 'cft', label: '无机晶体场 (CFT 显色/磁矩)', icon: <Gem className="w-3.5 h-3.5" /> },
              { id: 'physchem', label: '热力学 / 动力学 / 酸碱滴定', icon: <Activity className="w-3.5 h-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg border-b-2 transition-colors ${
                tab === t.id
                  ? 'border-sky-400 text-sky-300 bg-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {/* TAB 1: HMO / FMO */}
          {tab === 'mo' && huckel && (
            <div className="space-y-4">
              {!huckel.hasPiSystem ? (
                <div className="p-6 text-center rounded-lg bg-slate-950/70 border border-slate-800 text-xs text-slate-400">
                  {huckel.aromaticityNote}。请在画布中选择或绘制含双键/共轭环/羰基的分子（如苯、1,3-丁二烯、环己烯、丙酮）即可自动求解 Hückel 分子轨道矩阵。
                </div>
              ) : (
                <>
                  {/* Summary Strip */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">共轭 π 中心 / π 电子数</div>
                      <div className="font-mono text-sm font-semibold text-sky-300">
                        {huckel.piAtomIds.length} 原子 · {huckel.totalPiElectrons} e⁻
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">HOMO–LUMO 能隙</div>
                      <div className="font-mono text-sm font-semibold text-emerald-300">
                        {huckel.homoLumoGapBeta !== null
                          ? `${huckel.homoLumoGapBeta.toFixed(3)} |β| (≈ ${huckel.homoLumoGapEv?.toFixed(2)} eV)`
                          : '—'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">总 π 离域稳定化能</div>
                      <div className="font-mono text-sm font-semibold text-amber-300">
                        {huckel.delocalizationEnergyBeta.toFixed(3)} |β|
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">3D 前线轨道可视化</div>
                      <div className="flex gap-1 mt-1">
                        {(['none', 'homo', 'lumo'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => activate3DOrbital(m)}
                            className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono ${
                              orbitalOverlayMode === m
                                ? 'cb-block-active font-semibold'
                                : 'cb-btn-secondary'
                            }`}
                          >
                            {m === 'none' ? '关' : m.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Aromaticity Banner */}
                  <div
                    className={`p-2.5 rounded-lg border text-xs ${
                      huckel.aromaticity === 'aromatic'
                        ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                        : huckel.aromaticity === 'antiaromatic'
                          ? 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                          : 'bg-slate-950/70 border-slate-800 text-slate-300'
                    }`}
                  >
                    <strong>Hückel 芳香性判定：</strong>
                    {huckel.aromaticityNote}
                  </div>

                  {/* MO Ladder + Per-Atom FMO Table */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-5 p-3 rounded-lg bg-slate-950/70 border border-slate-800">
                      <div className="text-xs font-semibold text-slate-200 mb-2">
                        分子轨道能级图 (Jacobi 精确本征值 E_k = α + x_k β)
                      </div>
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {[...huckel.orbitals].reverse().map((o) => (
                          <div
                            key={o.index}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded border text-[calc(0.6875rem*var(--cb-text-scale))] font-mono ${
                              o.label === 'HOMO' || o.label === 'SOMO'
                                ? 'bg-sky-500/15 border-sky-500/60 text-sky-200'
                                : o.label === 'LUMO'
                                  ? 'bg-violet-500/15 border-violet-500/60 text-violet-200'
                                  : 'bg-slate-900 border-slate-800 text-slate-300'
                            }`}
                          >
                            <span>
                              ψ{o.index} ({o.label})
                            </span>
                            <span>
                              α {o.xBeta >= 0 ? `+ ${o.xBeta.toFixed(3)}` : `− ${Math.abs(o.xBeta).toFixed(3)}`} β
                            </span>
                            <span className="text-amber-300">
                              {o.occupancy === 2 ? '↑↓' : o.occupancy === 1 ? '↑' : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="lg:col-span-7 p-3 rounded-lg bg-slate-950/70 border border-slate-800 overflow-x-auto">
                      <div className="text-xs font-semibold text-slate-200 mb-2">
                        各原子前线轨道系数 (LCAO) 与 Fukui 亲电/亲核反应位点预测
                      </div>
                      <table className="w-full text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-left">
                        <thead>
                          <tr className="text-slate-400 border-b border-slate-800">
                            <th className="py-1 pr-2">原子</th>
                            <th className="py-1 pr-2">π 电荷密度 q_i</th>
                            <th className="py-1 pr-2">c_HOMO</th>
                            <th className="py-1 pr-2">c_LUMO</th>
                            <th className="py-1 pr-2 text-sky-300">f⁻ (亲电进攻)</th>
                            <th className="py-1 text-violet-300">f⁺ (亲核进攻)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {huckel.atomMetrics.map((m) => (
                            <tr key={m.atomId} className="border-b border-slate-800/60">
                              <td className="py-1 pr-2 text-slate-100">
                                {m.symbol}#{m.atomId}
                              </td>
                              <td className="py-1 pr-2 text-slate-300">{m.piChargeDensity.toFixed(3)}</td>
                              <td className={`py-1 pr-2 ${m.homoCoeff >= 0 ? 'text-sky-300' : 'text-rose-300'}`}>
                                {m.homoCoeff >= 0 ? '+' : ''}
                                {m.homoCoeff.toFixed(3)}
                              </td>
                              <td className={`py-1 pr-2 ${m.lumoCoeff >= 0 ? 'text-sky-300' : 'text-rose-300'}`}>
                                {m.lumoCoeff >= 0 ? '+' : ''}
                                {m.lumoCoeff.toFixed(3)}
                              </td>
                              <td className="py-1 pr-2 text-sky-300">{(m.fukuiElectrophilicAttack * 100).toFixed(1)}%</td>
                              <td className="py-1 text-violet-300">{(m.fukuiNucleophilicAttack * 100).toFixed(1)}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: Hybridization & VSEPR */}
          {tab === 'hybrid' && (
            <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 overflow-x-auto">
              <div className="text-xs text-slate-300 mb-2">
                自动识别共轭孤对电子离域（例如酰胺 N、酚氧 O 与相邻 π 键共轭时由 sp³ 平面化为 sp²）及含氧酸根/羧酸根等共振等价端基，给出各原子的杂化方式、VSEPR 电子对构型与分子空间构型；单原子离子与端基原子标注为不适用。
              </div>
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="py-1.5 pr-3">原子</th>
                    <th className="py-1.5 pr-3">σ 键 / π 键</th>
                    <th className="py-1.5 pr-3">孤对电子（对）</th>
                    <th className="py-1.5 pr-3">杂化方式</th>
                    <th className="py-1.5 pr-3">理想键角</th>
                    <th className="py-1.5 pr-3">电子对构型</th>
                    <th className="py-1.5">分子空间构型</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                  {hybridList.map((h) => (
                    <tr key={h.atomId} className="border-b border-slate-800/60">
                      <td className="py-1.5 pr-3 text-slate-100 font-semibold">
                        {h.symbol}#{h.atomId}
                      </td>
                      <td className="py-1.5 pr-3 text-slate-300">
                        {h.bondSummary}
                      </td>
                      <td className="py-1.5 pr-3 text-slate-300">
                        {h.lonePairsDisplay}
                        {h.conjugatedLonePair && (
                          <span className="ml-1 text-[calc(0.625rem*var(--cb-text-scale))] text-amber-300">(p-π共轭)</span>
                        )}
                      </td>
                      <td className={`py-1.5 pr-3 font-semibold ${h.hybridization.startsWith('不适用') ? 'text-slate-400 font-sans font-normal' : 'text-sky-300'}`}>
                        {h.hybridization}
                      </td>
                      <td className={`py-1.5 pr-3 ${h.idealAngle === '不适用' ? 'text-slate-400 font-sans' : 'text-emerald-300'}`}>
                        {h.idealAngle}
                      </td>
                      <td className="py-1.5 pr-3 font-sans text-slate-300">{h.electronGeometry}</td>
                      <td className="py-1.5 font-sans text-slate-100">{h.molecularGeometry}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 3: Hydrogen Schrödinger Equation */}
          {tab === 'schrodinger' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-3">
                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-200">
                    选择氢样原子量子数 (n, l, m) 与核电荷 Z
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {HYDROGEN_ORBITALS.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => setSelectedOrbId(o.id)}
                        className={`px-2.5 py-1 rounded text-xs font-mono border ${
                          selectedOrbId === o.id
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">核电荷数 Z (H=1, He⁺=2, Li²⁺=3...)</span>
                      <span className="font-mono text-sky-300">Z = {nuclearZ}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={1}
                      value={nuclearZ}
                      onChange={(e) => setNuclearZ(Number(e.target.value))}
                      className="w-full accent-sky-400"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono pt-1">
                    <div className="p-2 rounded bg-slate-900 border border-slate-800">
                      <div className="text-slate-400">精确本征能 E_n</div>
                      <div className="text-emerald-300 font-semibold">
                        {evalHydrogenEnergyEv(orbSpec.n, nuclearZ).toFixed(3)} eV
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-900 border border-slate-800">
                      <div className="text-slate-400">节面数 (径向 / 角度)</div>
                      <div className="text-amber-300 font-semibold">
                        {orbSpec.radialNodes} 径向 · {orbSpec.angularNodes} 角度
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 flex flex-col items-center">
                  <div className="text-xs font-semibold text-slate-200 mb-2 self-start">
                    波函数截面 ψ(x, 0, z) 相位分布（蓝 = 正相 +, 红 = 负相 −）
                  </div>
                  <canvas
                    ref={canvasRef}
                    className="w-60 h-60 rounded-lg border border-slate-700"
                  />
                </div>
              </div>

              <div className="lg:col-span-7 p-3 rounded-lg bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-200 mb-1">
                    径向概率分布函数 P(r) = 4πr² |R_{orbSpec.n},{orbSpec.l}(r)|²（原子单位 a₀）
                  </div>
                  <p className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 mb-3">
                    由关联拉盖尔多项式 L_(n−l−1)^(2l+1)(2Zr/n) 与精确指数衰减实时求解，直观展示波峰（最概然半径）与径向节面零点。
                  </p>
                  {(() => {
                    const W = 440;
                    const H = 220;
                    const pad = 32;
                    const maxR = radialData[radialData.length - 1]?.r || 20;
                    const maxP = Math.max(...radialData.map((d) => d.prob), 1e-6);
                    const poly = radialData
                      .map((d) => {
                        const x = pad + (d.r / maxR) * (W - pad * 2);
                        const y = H - pad - (d.prob / maxP) * (H - pad * 2);
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ');
                    return (
                      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-56 bg-slate-900 rounded-lg border border-slate-800">
                        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="#475569" strokeWidth="1" />
                        <line x1={pad} y1={pad} x2={pad} y2={H - pad} stroke="#475569" strokeWidth="1" />
                        <polyline fill="none" stroke="#38bdf8" strokeWidth="2.2" points={poly} />
                        <text x={W - 60} y={H - 8} fontSize="10" fill="#94a3b8">
                          r / a₀ ({maxR})
                        </text>
                        <text x={8} y={18} fontSize="10" fill="#94a3b8">
                          P(r)
                        </text>
                      </svg>
                    );
                  })()}
                </div>
                <div className="mt-3 p-2.5 rounded bg-slate-900 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 font-mono">
                  Ĥψ = [−(ℏ²/2μ)∇² − Ze²/(4πε₀r)] ψ_{orbSpec.n},{orbSpec.l},{orbSpec.m} = E_{orbSpec.n} ψ
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: Organic Spectroscopy (IR + 1H/13C NMR) */}
          {tab === 'spectroscopy' && spec && (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    模拟红外吸收光谱 (IR Transmittance %, 4000 → 400 cm⁻¹)
                  </span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                    识别特征峰 {spec.ir.peaks.length} 组
                  </span>
                </div>
                {(() => {
                  const W = 720;
                  const H = 185;
                  const pad = 28;
                  const toX = (cm1: number) => pad + ((4000 - cm1) / 3600) * (W - pad * 2);
                  const toY = (tr: number) => H - pad - (tr / 100) * (H - pad * 2);
                  const poly = spec.ir.curve.map((pt) => `${toX(pt.cm1).toFixed(1)},${toY(pt.transmittance).toFixed(1)}`).join(' ');
                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44 bg-slate-900 rounded-lg border border-slate-800">
                      {[4000, 3000, 2000, 1500, 1000, 500].map((tick) => (
                        <g key={tick}>
                          <line x1={toX(tick)} y1={pad} x2={toX(tick)} y2={H - pad} stroke="#1e293b" strokeWidth="1" />
                          <text x={toX(tick)} y={H - 8} textAnchor="middle" fontSize="9" fill="#94a3b8">
                            {tick}
                          </text>
                        </g>
                      ))}
                      <polyline fill="none" stroke="#38bdf8" strokeWidth="1.8" points={poly} />
                      <text x={6} y={18} fontSize="9" fill="#94a3b8">%T</text>
                      <text x={W - 65} y={18} fontSize="9" fill="#94a3b8">波数 (cm⁻¹)</text>
                    </svg>
                  );
                })()}
                <div className="flex flex-wrap gap-1.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                  {spec.ir.peaks.map((pk, idx) => (
                    <span key={idx} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-sky-200 font-mono">
                      {pk.wavenumber} cm⁻¹ · {pk.assignment}
                    </span>
                  ))}
                </div>
              </div>

              {/* Visual ¹H NMR Multiplet Spectrum (12 -> 0 ppm IUPAC right-to-left) */}
              <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    模拟 ¹H NMR 多重峰谱图（12 → 0 ppm · 已按拓扑对称性自动归并化学等价质子）
                  </span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                    独立信号 {spec.hnmr.length} 组
                  </span>
                </div>
                {(() => {
                  const W = 720;
                  const H = 150;
                  const pad = 26;
                  const toX = (ppm: number) => pad + ((12.5 - ppm) / 12.5) * (W - pad * 2);
                  const toY = (val: number) => H - pad - (val / 100) * (H - pad * 2 - 12);
                  const poly = spec.hnmrCurve
                    .map((pt) => `${toX(pt.ppm).toFixed(1)},${toY(pt.intensity).toFixed(1)}`)
                    .join(' ');
                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-36 bg-slate-900 rounded-lg border border-slate-800">
                      {[12, 10, 8, 6, 4, 2, 0].map((tick) => (
                        <g key={tick}>
                          <line x1={toX(tick)} y1={pad - 8} x2={toX(tick)} y2={H - pad} stroke="#1e293b" strokeWidth="1" />
                          <text x={toX(tick)} y={H - 8} textAnchor="middle" fontSize="9" fill="#94a3b8">
                            {tick}
                          </text>
                        </g>
                      ))}
                      <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="#334155" strokeWidth="1" />
                      {spec.hnmr.length > 0 && (
                        <polyline fill="none" stroke="#10b981" strokeWidth="1.6" points={poly} />
                      )}
                      {spec.hnmr.slice(0, 8).map((h, i) => (
                        <text
                          key={i}
                          x={toX(h.shiftPpm)}
                          y={16 + (i % 2) * 11}
                          textAnchor="middle"
                          fontSize="8.5"
                          fill="#6ee7b7"
                          fontFamily="ui-monospace, monospace"
                        >
                          {h.protons}H({h.multiplicity})
                        </text>
                      ))}
                      <text x={W - 60} y={H - 8} fontSize="9" fill="#94a3b8">δ (ppm)</text>
                    </svg>
                  );
                })()}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 overflow-x-auto">
                  <div className="text-xs font-semibold text-slate-200 mb-2">
                    ¹H NMR 预测（化学位移 δ、积分氢数与 n+1 裂分）
                  </div>
                  <table className="w-full text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-left">
                    <thead>
                      <tr className="text-slate-400 border-b border-slate-800">
                        <th className="py-1 pr-2">δ (ppm)</th>
                        <th className="py-1 pr-2">裂分</th>
                        <th className="py-1 pr-2">积分</th>
                        <th className="py-1">化学环境</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spec.hnmr.length === 0 ? (
                        <tr><td colSpan={4} className="py-3 text-slate-500">当前分子无隐式/显式氢信号</td></tr>
                      ) : (
                        spec.hnmr.map((h, i) => (
                          <tr key={i} className="border-b border-slate-800/60">
                            <td className="py-1 pr-2 text-emerald-300 font-semibold">{h.shiftPpm.toFixed(2)}</td>
                            <td className="py-1 pr-2 text-amber-300">{h.multiplicity}{h.jHz > 0 ? ` (${h.jHz} Hz)` : ''}</td>
                            <td className="py-1 pr-2 text-sky-300">{h.protons}H</td>
                            <td className="py-1 font-sans text-slate-300">{h.environment}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 overflow-x-auto">
                  <div className="text-xs font-semibold text-slate-200 mb-2">
                    ¹³C NMR 预测（Grant–Paul 化学位移归属）
                  </div>
                  <table className="w-full text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-left">
                    <thead>
                      <tr className="text-slate-400 border-b border-slate-800">
                        <th className="py-1 pr-2">δ (ppm)</th>
                        <th className="py-1">碳原子环境</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spec.cnmr.length === 0 ? (
                        <tr><td colSpan={2} className="py-3 text-slate-500">当前分子不含碳原子</td></tr>
                      ) : (
                        spec.cnmr.map((c, i) => (
                          <tr key={i} className="border-b border-slate-800/60">
                            <td className="py-1 pr-3 text-violet-300 font-semibold">{c.shiftPpm.toFixed(1)}</td>
                            <td className="py-1 font-sans text-slate-300">{c.environment}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {hrmsSummary && (
                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-200">
                      HRMS 高分辨质谱与精细同位素峰簇 ({hrmsSummary.adductLabel})
                    </span>
                    <span className="font-mono text-sky-300">
                      {hrmsSummary.formula} · 精确质量 {hrmsSummary.monoisotopicNeutralMass.toFixed(5)} Da · [M+H]⁺ {hrmsSummary.monoisotopicMz.toFixed(5)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono">
                    {hrmsSummary.peaks.slice(0, 6).map((pk) => (
                      <span
                        key={pk.label}
                        className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-200"
                      >
                        {pk.label}: {pk.mz.toFixed(4)} ({pk.relIntensityPct.toFixed(1)}%)
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: Inorganic Crystal Field Theory (CFT) */}
          {tab === 'cft' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-3">
                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-200">1. 选择中心过渡金属离子</div>
                  <div className="flex flex-wrap gap-1.5">
                    {METAL_IONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMetalId(m.id)}
                        className={`px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-mono border ${
                          metalId === m.id
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-200">2. 光谱化学序列配体（弱场 → 强场）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {SPECTROCHEMICAL_LIGANDS.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => setLigandId(l.id)}
                        className={`px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-mono border ${
                          ligandId === l.id
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {l.formula}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
                  <div className="text-xs font-semibold text-slate-200">3. 配位几何构型</div>
                  <div className="grid grid-cols-3 gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                    {(
                      [
                        { id: 'octahedral', label: '八面体 (O_h)' },
                        { id: 'tetrahedral', label: '四面体 (T_d)' },
                        { id: 'square_planar', label: '平面四方 (D_4h)' },
                      ] as const
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setCftGeom(g.id)}
                        className={`py-1.5 rounded border ${
                          cftGeom === g.id
                            ? 'bg-violet-500/20 border-violet-400 text-violet-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 p-4 rounded-lg bg-slate-950/70 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      {metalSpec.label} + {ligandSpec.formula} ({ligandSpec.nameZh} · {ligandSpec.strength})
                    </div>
                    <div className="text-xs text-sky-300 font-mono mt-0.5">
                      d 轨道电子构型：{cft.configNotation} · {cft.spinState}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const metaMap: Record<string, [number, number]> = {
                          ti3: [22, 3], v3: [23, 3], cr3: [24, 3], mn2: [25, 2],
                          fe2: [26, 2], fe3: [26, 3], co2: [27, 2], co3: [27, 3],
                          ni2: [28, 2], cu2: [29, 2],
                        };
                        const [mz, ox] = metaMap[metalSpec.id] ?? [26, 2];
                        const node = buildCftComplexNode(mz, ox, ligandSpec.formula, cftGeom);
                        appendReactionNetworkToCanvas(
                          [node],
                          [],
                          `已将配合物 ${node.title} 写入画布`
                        );
                        setShowQuantumModal(false);
                      }}
                      className="cb-btn-secondary px-2.5 py-1.5 rounded-lg text-xs inline-flex items-center gap-1"
                      title="将该过渡金属配合物的简化配位拓扑写入无限画布"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      写入画布
                    </button>
                    {/* Virtual Solution Color Vial */}
                    <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700">
                    <div
                      className="w-8 h-8 rounded-full border-2 border-white/40 shadow-inner"
                      style={{ backgroundColor: cft.observedColorHex, boxShadow: `0 0 14px ${cft.observedColorHex}66` }}
                    />
                    <div className="text-[calc(0.6875rem*var(--cb-text-scale))]">
                      <div className="text-slate-400">溶液预测互补色</div>
                      <div className="font-semibold text-slate-100">{cft.observedColorName}</div>
                    </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono">
                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400">分裂能 Δ / 成对能 P</div>
                    <div className="text-sky-300 font-semibold">
                      {cft.deltaCm1} / {cft.pairingEnergyCm1} cm⁻¹
                    </div>
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">({cft.deltaKjMol} kJ/mol)</div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400">CFSE 稳定化能</div>
                    <div className="text-emerald-300 font-semibold">{cft.cfseFormulaText}</div>
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                      轨道 {cft.cfseKjMol} kJ/mol
                      {cft.pairingPenaltyCount > 0 ? ` · 含成对能 ${cft.netCfseWithPairingKjMol} kJ/mol` : ''}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400">磁矩 μ_eff (未成对 e⁻)</div>
                    <div className="text-amber-300 font-semibold">
                      {cft.magneticMomentBM} μ_B ({cft.unpairedElectrons} e⁻)
                    </div>
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                      {cft.unpairedElectrons > 0 ? '顺磁性' : '抗磁性'}
                      {cft.spinForbidden ? ' · d⁵ 自旋禁阻' : ''}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400">d–d 吸收波长</div>
                    <div className="text-violet-300 font-semibold">{cft.absorbedColor}</div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800 col-span-2">
                    <div className="text-slate-400">Jahn–Teller 畸变判定</div>
                    <div className="text-slate-100 font-sans">
                      {cft.jahnTeller === '强畸变'
                        ? '强畸变（e_g 轨道不对称占据，例如 d⁹ Cu²⁺ 沿 z 轴显著拉长）'
                        : cft.jahnTeller === '弱畸变'
                          ? cft.geometry === 'octahedral'
                            ? '弱畸变（t₂g 轨道不对称占据，轻微键长分化）'
                            : cft.geometry === 'tetrahedral'
                              ? '弱畸变（四面体简并 e / t₂ 轨道不对称占据，轻微键角/键长分化）'
                              : '弱畸变（平面四方简并 (dxz, dyz) 轨道不对称占据）'
                          : '无显著 Jahn–Teller 畸变（简并轨道电子占据对称）'}
                    </div>
                  </div>
                </div>

                {/* d-Orbital Crystal Field Splitting Energy Diagram SVG */}
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <div className="flex items-center justify-between text-[calc(0.6875rem*var(--cb-text-scale))] mb-1">
                    <span className="text-slate-300 font-semibold">d 轨道晶体场能级分裂与自旋排布</span>
                    <span className="text-slate-400 font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
                      虚线 = 球对称能级重心 (0)
                    </span>
                  </div>
                  {(() => {
                    const W = 440;
                    const H = 175;
                    const minE = -0.75;
                    const maxE = cft.geometry === 'square_planar' ? 1.4 : 0.85;
                    const toY = (e: number) => 22 + ((maxE - e) / (maxE - minE)) * (H - 42);
                    const zeroY = toY(0);
                    return (
                      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40">
                        <line x1={26} y1={zeroY} x2={W - 20} y2={zeroY} stroke="#475569" strokeDasharray="4 3" strokeWidth="1" />
                        <text x={14} y={zeroY + 3} fontSize="9" fill="#64748b" fontFamily="ui-monospace, monospace">0</text>
                        {cft.levels.map((lv, li) => {
                          const y = toY(lv.energyRelDeltaO);
                          const nSlots = lv.slotElectrons.length;
                          const slotW = 36;
                          const gap = 12;
                          const totalW = nSlots * slotW + (nSlots - 1) * gap;
                          const startX = (W - totalW) / 2;
                          return (
                            <g key={li}>
                              <text x={startX - 10} y={y + 4} textAnchor="end" fontSize="10" fill="#94a3b8" fontFamily="ui-monospace, monospace">
                                {lv.label}
                              </text>
                              <text x={startX + totalW + 10} y={y + 4} textAnchor="start" fontSize="9.5" fill="#64748b" fontFamily="ui-monospace, monospace">
                                {lv.energyRelDeltaO >= 0 ? `+${lv.energyRelDeltaO.toFixed(2)}` : lv.energyRelDeltaO.toFixed(2)}Δ₀
                              </text>
                              {lv.slotElectrons.map((cnt, si) => {
                                const sx = startX + si * (slotW + gap);
                                return (
                                  <g key={si}>
                                    <line x1={sx} y1={y} x2={sx + slotW} y2={y} stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
                                    {cnt >= 1 && (
                                      <text x={sx + slotW * 0.34} y={y - 3} textAnchor="middle" fontSize="13" fontWeight="700" fill="#fbbf24">
                                        ↑
                                      </text>
                                    )}
                                    {cnt >= 2 && (
                                      <text x={sx + slotW * 0.68} y={y - 3} textAnchor="middle" fontSize="13" fontWeight="700" fill="#fb7185">
                                        ↓
                                      </text>
                                    )}
                                  </g>
                                );
                              })}
                            </g>
                          );
                        })}
                      </svg>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Thermodynamics, Kinetics & Exact Polyprotic Titration */}
          {tab === 'physchem' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Thermo & Kinetics */}
              <div className="lg:col-span-6 p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-3">
                <div className="text-xs font-semibold text-slate-200">
                  热力学平衡 ΔG°(T) 与 Arrhenius / Eyring 动力学
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  <label className="space-y-1">
                    <span className="flex justify-between text-slate-300">
                      <span>ΔH° (kJ/mol)</span>
                      <span className="font-mono text-sky-300">{deltaHKj}</span>
                    </span>
                    <input type="range" min={-150} max={150} value={deltaHKj} onChange={(e) => setDeltaHKj(Number(e.target.value))} className="w-full accent-sky-400" />
                  </label>
                  <label className="space-y-1">
                    <span className="flex justify-between text-slate-300">
                      <span>ΔS° (J/mol·K)</span>
                      <span className="font-mono text-sky-300">{deltaSJ}</span>
                    </span>
                    <input type="range" min={-250} max={250} value={deltaSJ} onChange={(e) => setDeltaSJ(Number(e.target.value))} className="w-full accent-sky-400" />
                  </label>
                  <label className="space-y-1">
                    <span className="flex justify-between text-slate-300">
                      <span>活化能 Eₐ (kJ/mol)</span>
                      <span className="font-mono text-amber-300">{eaKj}</span>
                    </span>
                    <input type="range" min={20} max={160} value={eaKj} onChange={(e) => setEaKj(Number(e.target.value))} className="w-full accent-amber-400" />
                  </label>
                  <label className="space-y-1">
                    <span className="flex justify-between text-slate-300">
                      <span>温度 T (K)</span>
                      <span className="font-mono text-amber-300">{thermoTempK} K</span>
                    </span>
                    <input type="range" min={200} max={600} step={5} value={thermoTempK} onChange={(e) => setThermoTempK(Number(e.target.value))} className="w-full accent-amber-400" />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono">
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400">ΔG°({thermoTempK} K)</div>
                    <div className={thermo.spontaneous ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                      {thermo.deltaGKj.toFixed(2)} kJ/mol ({thermo.spontaneous ? '自发' : '非自发'})
                    </div>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400">平衡常数 log₁₀(K_eq)</div>
                    <div className="text-sky-300 font-semibold">{thermo.log10Keq.toFixed(2)}</div>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400">Arrhenius k(T)</div>
                    <div className="text-amber-300 font-semibold">{thermo.kArrhenius.toExponential(2)} s⁻¹</div>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400">自发转变临界温度</div>
                    <div className="text-slate-200">
                      {thermo.crossoverTempK ? `${thermo.crossoverTempK.toFixed(1)} K` : '全温区同号'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Exact Polyprotic Acid-Base Titration Curve */}
              <div className="lg:col-span-6 p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">
                    严格电荷守恒酸碱滴定曲线 (0.10 M NaOH 滴定 25 mL 0.10 M 酸)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {ACID_PRESETS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAcidId(a.id)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
                        acidId === a.id
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      {a.formula}
                    </button>
                  ))}
                </div>
                {(() => {
                  const W = 420;
                  const H = 195;
                  const pad = 28;
                  const maxV = titration.points[titration.points.length - 1]?.volumeMl || 50;
                  const toX = (v: number) => pad + (v / maxV) * (W - pad * 2);
                  const toY = (p: number) => H - pad - (Math.max(0, Math.min(14, p)) / 14) * (H - pad * 2);
                  const poly = titration.points.map((pt) => `${toX(pt.volumeMl).toFixed(1)},${toY(pt.pH).toFixed(1)}`).join(' ');
                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48 bg-slate-900 rounded-lg border border-slate-800">
                      <line x1={pad} y1={toY(7)} x2={W - pad} y2={toY(7)} stroke="#334155" strokeDasharray="3 3" />
                      <polyline fill="none" stroke="#10b981" strokeWidth="2.2" points={poly} />
                      {titration.equivalencePoints.map((ep, i) => (
                        <g key={i}>
                          <circle cx={toX(ep.volumeMl)} cy={toY(ep.pH)} r="4" fill="#f59e0b" />
                          <text x={toX(ep.volumeMl)} y={toY(ep.pH) - 7} textAnchor="middle" fontSize="8.5" fill="#fde68a">
                            EP{i + 1} ({ep.pH.toFixed(1)})
                          </text>
                        </g>
                      ))}
                      <text x={6} y={16} fontSize="9" fill="#94a3b8">
                        pH
                      </text>
                      <text x={W - 65} y={H - 6} fontSize="9" fill="#94a3b8">
                        V(NaOH) mL
                      </text>
                    </svg>
                  );
                })()}
                <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 flex flex-wrap gap-2">
                  {titration.bufferZones.map((b, i) => (
                    <span key={i} className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800">
                      {b.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
