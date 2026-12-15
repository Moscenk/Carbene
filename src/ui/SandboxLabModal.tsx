import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Flame,
  FlaskConical,
  Play,
  Plus,
  Sparkles,
  Sun,
  CheckCircle2,
  Thermometer,
  Trophy,
  X,
} from 'lucide-react';
import {
  SANDBOX_SUBSTANCE_PRESETS,
  simulateReactionSandbox,
  type EnergyMode,
  type SandboxPathwayOutcome,
  type SolventClass,
} from '../kernel/reactionSandbox';
import { graphToSmilesWorker, molfileTo3DSdfWorker, smilesTo2DMolfileWorker } from '../services/oclWorkerClient';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { buildReactionTrajectory } from '../viewer3d/trajectoryBuilder';

export const SandboxLabModal: React.FC = () => {
  const showSandboxModal = useWorkspaceStore((s) => s.showSandboxModal);
  const setShowSandboxModal = useWorkspaceStore((s) => s.setShowSandboxModal);
  const setShowPredictModal = useWorkspaceStore((s) => s.setShowPredictModal);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const setActiveTrajectory = useWorkspaceStore((s) => s.setActiveTrajectory);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const [reagentsText, setReagentsText] = useState('NaOH');
  const [tempK, setTempK] = useState(298);
  const [solvent, setSolvent] = useState<SolventClass>('polar_aprotic');
  const [energyMode, setEnergyMode] = useState<EnergyMode>('thermal');
  const [ph, setPh] = useState(13);
  const [selectedPathIdx, setSelectedPathIdx] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  // 寓教于乐：互动化学闯关任务（实时判定当前沙盒条件是否达成目标）
  const [challengeIdx, setChallengeIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!showSandboxModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSandboxModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSandboxModal, setShowSandboxModal]);

  const sim = useMemo(() => {
    if (!activeNode) return null;
    return simulateReactionSandbox(
      activeNode.graph,
      reagentsText,
      { tempK, solvent, energyMode, ph },
      activeNode.title
    );
  }, [activeNode, reagentsText, tempK, solvent, energyMode, ph]);

  if (!showSandboxModal) return null;

  const CHALLENGES = [
    {
      title: '关卡 1：热力学调控 E2 消除',
      goal: '投入 2-溴丙烷 + NaOH，通过调节温度使 E2 消除分支比 > 85%',
      check: () =>
        Boolean(sim?.pathways.some((p) => p.mechanism.id === 'e2' && p.branchingPercent >= 85)),
      hint: 'E2 活化熵高于 Sₙ2，试着把温度滑块拉高到 410 K 以上！',
    },
    {
      title: '关卡 2：Woodward–Hoffmann 光化学翻转',
      goal: '投入 1,3-丁二烯 + 乙烯，在不换底物的前提下触发 [2+2] 环加成而非 Diels–Alder',
      check: () => Boolean(sim?.pathways[0]?.mechanism.id === 'photo_2_2'),
      hint: '将反应能量模式从热力学 (Δ) 切换为紫外光照 (hν)！',
    },
    {
      title: '关卡 3：排雷同锅互斥试剂',
      goal: '在试剂栏输入“足量氢氧化钠和PCl3”，观察系统拦截同锅中和水解陷阱',
      check: () => Boolean(sim && sim.reagentConflicts.some((c) => c.severity === 'error')),
      hint: '同时投入强碱 (NaOH) 与卤化磷 (PCl3) 即可触发确定性安全体检！',
    },
  ];
  const activeChallenge = challengeIdx !== null ? CHALLENGES[challengeIdx] : null;
  const challengePassed = activeChallenge ? activeChallenge.check() : false;

  const selectedPath: SandboxPathwayOutcome | null =
    sim && sim.pathways.length > 0
      ? sim.pathways[Math.min(selectedPathIdx, sim.pathways.length - 1)]
      : null;

  const handleLoadSubstratePreset = async (name: string, smiles: string) => {
    setActionMsg(`正在加载底物 ${name}...`);
    await importByNameOrSmiles(smiles);
    setSelectedPathIdx(0);
    setActionMsg(null);
  };

  const handleAddReagentChip = (label: string) => {
    setReagentsText((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return label;
      if (trimmed.toLowerCase().includes(label.toLowerCase())) return trimmed;
      return `${trimmed}, ${label}`;
    });
  };

  const handleSpawnProduct = async (path: SandboxPathwayOutcome) => {
    if (!path.predictedProductSmiles) return;
    setActionMsg(`正在将 ${path.predictedProductName} 生成至画布并自动执行 2D/3D 规范计算...`);
    await importByNameOrSmiles(path.predictedProductSmiles);
    setActionMsg(`已将产物「${path.predictedProductName}」添加到画布`);
  };

  const handlePlay3DAnimation = async (path: SandboxPathwayOutcome) => {
    if (!activeNode || !path.predictedProductSmiles) return;
    setAnimating(true);
    setActionMsg('正在基于 MMFF94s 实算反应物与产物 3D 构象并生成 25 帧过渡态插值轨迹...');
    try {
      const rSmiles = (await graphToSmilesWorker(activeNode.graph)) || 'CCBr';
      const rMol2d = await smilesTo2DMolfileWorker(rSmiles);
      const rSdf3d = await molfileTo3DSdfWorker(rMol2d);
      const pMol2d = await smilesTo2DMolfileWorker(path.predictedProductSmiles);
      const pSdf3d = await molfileTo3DSdfWorker(pMol2d);
      if (!rSdf3d || !pSdf3d) {
        setActionMsg('无法为当前体系生成完整的 3D 构象（请尝试有机分子底物或改用 GFN2-xTB）');
        return;
      }
      const traj = buildReactionTrajectory(rSdf3d, pSdf3d, 25);
      if (!traj) {
        setActionMsg('3D 轨迹对齐失败');
        return;
      }
      setActiveTrajectory({
        title: `${activeNode.title} → ${path.predictedProductName ?? '产物'} (${path.mechanism.nameZh})`,
        trajectory: traj,
        energyProfile: path.energyProfile,
      });
      setShowSandboxModal(false);
    } catch (err) {
      setActionMsg(`3D 动画生成失败：${String(err)}`);
    } finally {
      setAnimating(false);
    }
  };

  // Build smooth SVG energy profile path
  const renderEnergySvg = (path: SandboxPathwayOutcome) => {
    const pts = path.energyProfile;
    const W = 420;
    const H = 165;
    const padX = 34;
    const padY = 22;
    const minE = Math.min(...pts.map((p) => p.energyKj), -30) - 15;
    const maxE = Math.max(...pts.map((p) => p.energyKj), 60) + 18;
    const toX = (xi: number) => padX + xi * (W - padX * 2);
    const toY = (e: number) => H - padY - ((e - minE) / Math.max(1, maxE - minE)) * (H - padY * 2);

    // Smooth cubic Catmull-Rom-like polyline via midpoint quadratic curves
    const coords = pts.map((p) => ({ ...p, x: toX(p.xi), y: toY(p.energyKj) }));
    let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const curr = coords[i];
      const next = coords[i + 1];
      const midX = (curr.x + next.x) / 2;
      d += ` C ${midX.toFixed(1)} ${curr.y.toFixed(1)}, ${midX.toFixed(1)} ${next.y.toFixed(1)}, ${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
    }

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40 bg-slate-950/90 rounded-lg border border-slate-800">
        {/* Zero line */}
        <line
          x1={padX}
          y1={toY(0)}
          x2={W - padX}
          y2={toY(0)}
          stroke="#334155"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text x={6} y={toY(0) + 3} fontSize="9" fill="#64748b">
          0
        </text>
        <text x={8} y={14} fontSize="9" fill="#94a3b8">
          ΔG (kJ/mol)
        </text>
        <text x={W - 64} y={H - 5} fontSize="9" fill="#94a3b8">
          反应坐标 ξ →
        </text>

        <path d={d} fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />

        {coords.map((c, idx) => (
          <g key={idx}>
            <circle
              cx={c.x}
              cy={c.y}
              r={c.kind === 'ts' ? 4.5 : 3.5}
              fill={
                c.kind === 'ts'
                  ? '#f59e0b'
                  : c.kind === 'intermediate'
                    ? '#a855f7'
                    : c.kind === 'product'
                      ? '#10b981'
                      : '#38bdf8'
              }
            />
            <text
              x={c.x}
              y={c.kind === 'ts' ? c.y - 8 : c.y + 13}
              textAnchor="middle"
              fontSize="8.5"
              fill="#e2e8f0"
            >
              {c.energyKj > 0 ? `+${c.energyKj}` : c.energyKj}
            </text>
          </g>
        ))}
      </svg>
    );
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
        if (e.target === e.currentTarget) setShowSandboxModal(false);
      }}
    >
      <div className="w-full max-w-5xl max-h-[90vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-900/95">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              反应沙盒 (Universe Sandbox) — 条件动力学竞争与自动机理引用
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowSandboxModal(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 寓教于乐：互动闯关任务条 */}
        <div className="px-4 py-2 border-b border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
              <Trophy className="w-3.5 h-3.5" />
              寓教于乐闯关：
            </span>
            {CHALLENGES.map((ch, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setChallengeIdx(challengeIdx === idx ? null : idx)}
                className={`px-2 py-0.5 rounded border text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  challengeIdx === idx
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {ch.title}
              </button>
            ))}
          </div>
          {activeChallenge && (
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[calc(0.6875rem*var(--cb-text-scale))] ${
                challengePassed
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
              }`}
            >
              {challengePassed ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>闯关成功！{activeChallenge.goal}</span>
                </>
              ) : (
                <span>目标：{activeChallenge.goal}（提示：{activeChallenge.hint}）</span>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Column: Vessel Inputs & Conditions */}
          <div className="lg:col-span-5 space-y-3">
            {/* Active Substrate */}
            <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">1. 当前反应釜底物</span>
                <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-sky-300 truncate max-w-[180px]">
                  {activeNode?.title ?? '未选中'}
                </span>
              </div>
              {sim && (
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                  自动识别官能团：<span className="text-emerald-300">{sim.substrateSummary}</span>
                </div>
              )}
              <div className="pt-1">
                <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 mb-1">一键投入经典教学底物：</div>
                <div className="flex flex-wrap gap-1">
                  {SANDBOX_SUBSTANCE_PRESETS.filter((p) => p.role === 'substrate').map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => void handleLoadSubstratePreset(p.name, p.smiles)}
                      title={p.note}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-200 border border-slate-700"
                    >
                      {p.name.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Reagents */}
            <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
              <label className="block text-xs font-semibold text-slate-200">
                2. 投入反应试剂（支持中英文名称或 SMILES，逗号/“和”分隔）
              </label>
              <input
                type="text"
                value={reagentsText}
                onChange={(e) => {
                  setReagentsText(e.target.value);
                  setSelectedPathIdx(0);
                }}
                placeholder="例如：NaOH, t-BuOK, NaCN, HBr, Br2, 乙烯, 足量氢氧化钠和PCl3"
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <div className="flex flex-wrap gap-1">
                {SANDBOX_SUBSTANCE_PRESETS.filter((p) => p.role === 'reagent').map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleAddReagentChip(p.formula)}
                    title={p.note}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-sky-900/50 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 border border-slate-700"
                  >
                    <Plus className="w-2.5 h-2.5" />
                    {p.formula}
                  </button>
                ))}
              </div>
            </div>

            {/* Conditions */}
            <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-3">
              <div className="text-xs font-semibold text-slate-200">3. 实时调控反应条件</div>

              {/* Temperature */}
              <div>
                <div className="flex items-center justify-between text-[calc(0.6875rem*var(--cb-text-scale))] mb-1">
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    <Thermometer className="w-3.5 h-3.5 text-amber-400" />
                    反应温度 T
                  </span>
                  <span className="font-mono text-amber-300">
                    {tempK} K ({(tempK - 273.15).toFixed(0)} °C)
                  </span>
                </div>
                <input
                  type="range"
                  min={200}
                  max={500}
                  step={5}
                  value={tempK}
                  onChange={(e) => setTempK(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />
              </div>

              {/* Solvent */}
              <div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 mb-1">溶剂极性与质子性</div>
                <div className="grid grid-cols-3 gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  {(
                    [
                      { id: 'polar_aprotic', label: '极性非质子\n(DMSO/DMF)' },
                      { id: 'polar_protic', label: '极性质子\n(H₂O/EtOH)' },
                      { id: 'nonpolar', label: '非极性\n(THF/己烷)' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSolvent(s.id)}
                      className={`px-2 py-1.5 rounded border whitespace-pre-line leading-tight ${
                        solvent === s.id
                          ? 'bg-sky-500/20 border-sky-500 text-sky-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Thermal vs Photochemical */}
              <div className="grid grid-cols-2 gap-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
                <button
                  type="button"
                  onClick={() => setEnergyMode('thermal')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded border ${
                    energyMode === 'thermal'
                      ? 'bg-orange-500/20 border-orange-500 text-orange-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  热力学条件 (Δ)
                </button>
                <button
                  type="button"
                  onClick={() => setEnergyMode('photochemical')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded border ${
                    energyMode === 'photochemical'
                      ? 'bg-violet-500/20 border-violet-500 text-violet-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  紫外光照 (hν)
                </button>
              </div>

              {/* pH */}
              <div>
                <div className="flex items-center justify-between text-[calc(0.6875rem*var(--cb-text-scale))] mb-1">
                  <span className="text-slate-300">酸碱环境 pH</span>
                  <span className="font-mono text-sky-300">pH {ph.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={14}
                  step={0.5}
                  value={ph}
                  onChange={(e) => setPh(Number(e.target.value))}
                  className="w-full accent-sky-400"
                />
              </div>
            </div>
          </div>

          {/* Right Column: Live Competition, Auto-Cited Mechanism, PES & 3D Animation */}
          <div className="lg:col-span-7 space-y-3">
            {/* Reagent Conflict Alerts */}
            {sim && sim.reagentConflicts.length > 0 && (
              <div className="space-y-2">
                {sim.reagentConflicts.map((c, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-rose-950/70 border border-rose-500/60 text-xs space-y-1"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-rose-200">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      {c.title}
                    </div>
                    <p className="text-rose-200/90 leading-relaxed">{c.detail}</p>
                    <p className="text-amber-200 font-medium">建议：{c.suggestion}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Pathway Competition Bars */}
            {sim && sim.pathways.length > 0 && (
              <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    实时 Eyring 动力学竞争与产物分支比 (Curtin–Hammett)
                  </span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-400">
                    k = (k_BT/h) exp(−ΔG‡/RT)
                  </span>
                </div>
                <div className="space-y-1.5">
                  {sim.pathways.map((p, idx) => (
                    <button
                      key={p.mechanism.id}
                      type="button"
                      onClick={() => setSelectedPathIdx(idx)}
                      className={`w-full text-left p-2 rounded-lg border transition-colors ${
                        selectedPathIdx === idx
                          ? 'bg-sky-500/15 border-sky-500/60'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-100">
                          {p.mechanism.nameZh}
                          {p.predictedProductName && (
                            <span className="ml-1.5 font-normal text-emerald-300">
                              → {p.predictedProductName}
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-sky-300 font-semibold">
                          {p.branchingPercent.toFixed(1)}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mb-1">
                        <div
                          className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-200"
                          style={{ width: `${Math.max(2, p.branchingPercent)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                        <span>{p.conditionNote}</span>
                        <span className="font-mono shrink-0 ml-2">
                          ΔG‡ = {p.deltaGBarrierKj.toFixed(1)} kJ/mol
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Selected Mechanism Auto-Citation + Energy Diagram + Actions */}
            {selectedPath && (
              <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <BookOpen className="w-3.5 h-3.5" />
                    自动引用经典机理：{selectedPath.mechanism.nameZh}
                  </div>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 font-mono">
                    {selectedPath.mechanism.citation}
                  </span>
                </div>

                {/* Reaction Coordinate Energy Profile */}
                {renderEnergySvg(selectedPath)}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400 font-medium mb-0.5">动力学速率方程</div>
                    <div className="font-mono text-sky-300">{selectedPath.mechanism.rateLaw}</div>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400 font-medium mb-0.5">立体化学规律</div>
                    <div className="text-slate-200">{selectedPath.mechanism.stereochemistry}</div>
                  </div>
                </div>

                <div className="p-2 rounded bg-slate-900 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] space-y-1">
                  <div className="text-violet-300 font-medium">前线轨道 (FMO) / 轨道对称性解释</div>
                  <p className="text-slate-200 leading-relaxed">{selectedPath.mechanism.fmoExplanation}</p>
                </div>

                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 space-y-0.5">
                  {selectedPath.mechanism.stepsSummary.map((st, i) => (
                    <div key={i}>{st}</div>
                  ))}
                </div>

                {/* Action buttons */}
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  {selectedPath.predictedProductSmiles && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleSpawnProduct(selectedPath)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cb-btn-primary text-xs font-medium"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        生成产物到画布 (2D重排 + 3D实算)
                      </button>
                      <button
                        type="button"
                        disabled={animating}
                        onClick={() => void handlePlay3DAnimation(selectedPath)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cb-btn-secondary disabled:opacity-50 text-xs font-medium"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {animating ? '正在生成 3D 轨迹...' : '播放 3D 反应路径动画'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Escalate to Optional Offline AI Model */}
            {sim?.recommendOfflineAi && (
              <div className="p-3 rounded-lg bg-violet-950/40 border border-violet-500/40 flex items-center justify-between gap-3">
                <div className="text-xs text-violet-200 leading-relaxed">
                  <div className="font-semibold flex items-center gap-1 mb-0.5">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                    复杂/非预设体系可升级至离线 AI 预测
                  </div>
                  {sim.aiRecommendationReason}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowSandboxModal(false);
                    setShowPredictModal(true);
                  }}
                  className="shrink-0 px-3 py-1.5 rounded-md cb-pill-ai text-xs font-medium"
                >
                  打开 ReactionT5v2
                </button>
              </div>
            )}

            {actionMsg && (
              <div className="text-xs text-sky-300 bg-sky-950/50 border border-sky-800 rounded px-3 py-1.5">
                {actionMsg}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
