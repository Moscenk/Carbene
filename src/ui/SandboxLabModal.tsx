import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Flame,
  FlaskConical,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  CheckCircle2,
  Thermometer,
  Trophy,
  Undo2,
  X,
} from 'lucide-react';
import {
  CURVED_ARROW_CHALLENGES,
  evaluateUserCurvedArrows,
  type CurvedArrowEvaluation,
  type UserCurvedArrow,
} from '../kernel/isomerAndMechanismLab';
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
  const [sandboxMode, setSandboxMode] = useState<'conditions' | 'arrows'>('conditions');
  const [arrowLevelIdx, setArrowLevelIdx] = useState<number>(0);
  const [pendingFromSite, setPendingFromSite] = useState<string | null>(null);
  const [userArrows, setUserArrows] = useState<UserCurvedArrow[]>([]);
  const [arrowEval, setArrowEval] = useState<CurvedArrowEvaluation | null>(null);
  const [showArrowHint, setShowArrowHint] = useState(false);
  const [passedArrowIds, setPassedArrowIds] = useState<string[]>([]);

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

  const arrowChallenge = CURVED_ARROW_CHALLENGES[arrowLevelIdx] ?? CURVED_ARROW_CHALLENGES[0];

  const handleSelectArrowLevel = (idx: number) => {
    setArrowLevelIdx(idx);
    setPendingFromSite(null);
    setUserArrows([]);
    setArrowEval(null);
    setShowArrowHint(false);
  };

  const handleClickChallengeSite = (siteId: string) => {
    if (!pendingFromSite) {
      setPendingFromSite(siteId);
      return;
    }
    if (pendingFromSite === siteId) {
      setPendingFromSite(null);
      return;
    }
    const exists = userArrows.some((a) => a.fromSiteId === pendingFromSite && a.toSiteId === siteId);
    if (!exists) {
      setUserArrows((prev) => [...prev, { fromSiteId: pendingFromSite, toSiteId: siteId }]);
      setArrowEval(null);
    }
    setPendingFromSite(null);
  };

  const handleSubmitArrows = () => {
    const res = evaluateUserCurvedArrows(arrowChallenge, userArrows);
    setArrowEval(res);
    if (res.passed && !passedArrowIds.includes(arrowChallenge.id)) {
      setPassedArrowIds((prev) => [...prev, arrowChallenge.id]);
    }
  };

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
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-900/95 flex-wrap">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 cb-text-success" />
            <h2 className="text-sm font-semibold text-slate-100">
              反应沙盒与机理闯关
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSandboxMode('conditions')}
                className={`px-3 py-1 rounded-md font-medium ${
                  sandboxMode === 'conditions' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                反应条件沙盒
              </button>
              <button
                type="button"
                onClick={() => setSandboxMode('arrows')}
                className={`px-3 py-1 rounded-md font-medium ${
                  sandboxMode === 'arrows' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                亲手画弯箭头闯关 ({passedArrowIds.length}/{CURVED_ARROW_CHALLENGES.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowSandboxModal(false)}
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {sandboxMode === 'arrows' ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
            <div className="lg:col-span-4 space-y-2 bg-slate-950 border border-slate-800 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">机理关卡列表 (8 关)</span>
                <span className="cb-pill-success px-2 py-0.5 rounded font-mono">
                  已通关 {passedArrowIds.length}/{CURVED_ARROW_CHALLENGES.length}
                </span>
              </div>
              <div className="space-y-1.5 max-h-[55vh] overflow-y-auto pr-1">
                {CURVED_ARROW_CHALLENGES.map((ch, idx) => {
                  const done = passedArrowIds.includes(ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleSelectArrowLevel(idx)}
                      className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                        arrowLevelIdx === idx
                          ? 'cb-pill-accent font-semibold'
                          : 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">
                          #{ch.level} {ch.titleZh}
                        </span>
                        {done && <CheckCircle2 className="w-3.5 h-3.5 cb-text-success shrink-0" />}
                      </div>
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] opacity-80 mt-0.5">
                        {ch.categoryZh} · {ch.difficulty} · 需 {ch.requiredArrows.length} 条弯箭头
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-8 space-y-3">
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      关卡 {arrowChallenge.level}：{arrowChallenge.titleZh}
                    </div>
                    <div className="text-slate-300 mt-0.5">{arrowChallenge.promptZh}</div>
                  </div>
                  <span className="cb-pill-ai px-2.5 py-1 rounded font-mono shrink-0">
                    {arrowChallenge.equationZh}
                  </span>
                </div>

                {/* Interactive Curved Arrow SVG Stage */}
                <div className="relative rounded-xl bg-slate-900 border border-slate-800 p-2">
                  <svg viewBox="0 0 430 225" className="w-full h-60 select-none">
                    <defs>
                      <marker
                        id="cb-arrow-head"
                        markerWidth="8"
                        markerHeight="8"
                        refX="6"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M 0 0 L 8 4 L 0 8 z" fill="#f59e0b" />
                      </marker>
                    </defs>

                    {/* Static chemical bonds */}
                    {arrowChallenge.bonds.map((b) => {
                      const s1 = arrowChallenge.sites.find((s) => s.id === b.from);
                      const s2 = arrowChallenge.sites.find((s) => s.id === b.to);
                      if (!s1 || !s2) return null;
                      const dx = s2.x - s1.x;
                      const dy = s2.y - s1.y;
                      const len = Math.hypot(dx, dy) || 1;
                      const nx = (-dy / len) * 3.5;
                      const ny = (dx / len) * 3.5;
                      return (
                        <g key={b.id}>
                          <line
                            x1={s1.x + (b.order > 1 ? nx : 0)}
                            y1={s1.y + (b.order > 1 ? ny : 0)}
                            x2={s2.x + (b.order > 1 ? nx : 0)}
                            y2={s2.y + (b.order > 1 ? ny : 0)}
                            stroke="#cbd5e1"
                            strokeWidth="2.5"
                          />
                          {b.order >= 2 && (
                            <line
                              x1={s1.x - nx}
                              y1={s1.y - ny}
                              x2={s2.x - nx}
                              y2={s2.y - ny}
                              stroke="#cbd5e1"
                              strokeWidth="2.5"
                            />
                          )}
                        </g>
                      );
                    })}

                    {/* User drawn curved arrows */}
                    {userArrows.map((ua, idx) => {
                      const s1 = arrowChallenge.sites.find((s) => s.id === ua.fromSiteId);
                      const s2 = arrowChallenge.sites.find((s) => s.id === ua.toSiteId);
                      if (!s1 || !s2) return null;
                      const mx = (s1.x + s2.x) / 2;
                      const my = (s1.y + s2.y) / 2;
                      const dx = s2.x - s1.x;
                      const dy = s2.y - s1.y;
                      const len = Math.hypot(dx, dy) || 1;
                      const lift = Math.min(58, Math.max(28, len * 0.42));
                      const cx = mx - (-dy / len) * lift * 0.55;
                      const cy = my - Math.abs(dx / len) * lift - 24;
                      const endX = s2.x - (dx / len) * 20;
                      const endY = s2.y - (dy / len) * 20;
                      return (
                        <path
                          key={`${ua.fromSiteId}-${ua.toSiteId}-${idx}`}
                          d={`M ${s1.x} ${s1.y - 10} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`}
                          fill="none"
                          stroke="#f59e0b"
                          strokeWidth="2.5"
                          markerEnd="url(#cb-arrow-head)"
                        />
                      );
                    })}

                    {/* Clickable Donor / Acceptor Sites */}
                    {arrowChallenge.sites.map((site) => {
                      const isPicked = pendingFromSite === site.id;
                      const isBondSite = !site.atomSymbol;
                      const strokeCol = isPicked
                        ? '#38bdf8'
                        : site.role === 'donor'
                          ? '#f59e0b'
                          : site.role === 'acceptor'
                            ? '#10b981'
                            : '#a855f7';
                      return (
                        <g
                          key={site.id}
                          onClick={() => handleClickChallengeSite(site.id)}
                          className="cursor-pointer"
                        >
                          <title>{`${site.label}：${site.hintZh}`}</title>
                          <circle
                            cx={site.x}
                            cy={site.y}
                            r={isBondSite ? 15 : 21}
                            fill={isPicked ? '#0284c7' : '#0f172a'}
                            fillOpacity={isBondSite && !isPicked ? 0.85 : 1}
                            stroke={strokeCol}
                            strokeWidth={isPicked ? 3 : 1.8}
                            strokeDasharray={isBondSite ? '3 2' : undefined}
                          />
                          <text
                            x={site.x}
                            y={site.subLabel ? site.y - 1 : site.y + 4}
                            textAnchor="middle"
                            fill="#f8fafc"
                            fontSize={isBondSite ? '9.5' : '11.5'}
                            fontWeight="700"
                            fontFamily="monospace"
                          >
                            {site.atomSymbol ?? site.subLabel}
                          </text>
                          {site.subLabel && site.atomSymbol && (
                            <text
                              x={site.x}
                              y={site.y + 12}
                              textAnchor="middle"
                              fill="#fbbf24"
                              fontSize="8.5"
                              fontFamily="monospace"
                            >
                              {site.subLabel}
                            </text>
                          )}
                          <text
                            x={site.x}
                            y={site.y + (isBondSite ? 26 : 33)}
                            textAnchor="middle"
                            fill="#94a3b8"
                            fontSize="9"
                          >
                            {site.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>

                  <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))]">
                    <div className="text-slate-300">
                      {pendingFromSite
                        ? `已选定起点「${arrowChallenge.sites.find((s) => s.id === pendingFromSite)?.label}」，请点击电子流向的目标位点...`
                        : '操作：先点击电子富集起点（孤对/π键/σ键），再点击缺电子目标位点，即可画出一条弯箭头'}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={userArrows.length === 0}
                        onClick={() => {
                          setUserArrows((prev) => prev.slice(0, -1));
                          setArrowEval(null);
                        }}
                        className="cb-btn-secondary px-2 py-1 rounded inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        <Undo2 className="w-3 h-3" />
                        撤销
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUserArrows([]);
                          setPendingFromSite(null);
                          setArrowEval(null);
                        }}
                        className="cb-btn-secondary px-2 py-1 rounded inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        重置
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowArrowHint((v) => !v)}
                        className="cb-btn-secondary px-2 py-1 rounded"
                      >
                        {showArrowHint ? '隐藏提示' : '提示'}
                      </button>
                      <button
                        type="button"
                        onClick={handleSubmitArrows}
                        className="cb-pill-accent px-3 py-1 rounded font-semibold"
                      >
                        提交 BE 守恒判分 ({userArrows.length}/{arrowChallenge.requiredArrows.length})
                      </button>
                    </div>
                  </div>
                </div>

                {showArrowHint && (
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-700 cb-text-warn">
                    提示：{arrowChallenge.hintZh}
                  </div>
                )}

                {arrowEval && (
                  <div
                    className={`p-3 rounded-lg border space-y-1.5 ${
                      arrowEval.passed ? 'cb-pill-success' : 'cb-pill-danger'
                    }`}
                  >
                    <div className="font-semibold flex items-center justify-between">
                      <span>
                        {arrowEval.passed ? '🎉 判分通过！' : '⚠ 需要调整：'} {arrowEval.feedbackZh}
                      </span>
                      <span className="font-mono">{arrowEval.scorePct} 分</span>
                    </div>
                    <ul className="space-y-0.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                      {arrowEval.diagnostics.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
        {/* 寓教于乐：互动闯关任务条 */}
        <div className="px-4 py-2 border-b border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 cb-text-warn font-semibold">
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
                    ? 'cb-bg-warn-soft cb-border-warn-soft cb-text-warn'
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
                  ? 'cb-bg-success-soft cb-border-success-soft cb-text-success'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
              }`}
            >
              {challengePassed ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 cb-text-success" />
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
                <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono cb-text-accent truncate max-w-[180px]">
                  {activeNode?.title ?? '未选中'}
                </span>
              </div>
              {sim && (
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                  自动识别官能团：<span className="cb-text-success">{sim.substrateSummary}</span>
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
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:cb-border-accent"
              />
              <div className="flex flex-wrap gap-1">
                {SANDBOX_SUBSTANCE_PRESETS.filter((p) => p.role === 'reagent').map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleAddReagentChip(p.formula)}
                    title={p.note}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-800 hover:cb-bg-accent-soft-hover text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 border border-slate-700"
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
                    <Thermometer className="w-3.5 h-3.5 cb-text-warn" />
                    反应温度 T
                  </span>
                  <span className="font-mono cb-text-warn">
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
                  className="w-full cb-accent-warn"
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
                          ? 'cb-bg-accent-soft cb-border-accent-soft cb-text-accent'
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
                      ? 'cb-bg-warn-soft cb-border-warn-soft cb-text-warn'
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
                      ? 'cb-bg-kinetics-soft cb-border-kinetics-soft cb-text-kinetics'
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
                  <span className="font-mono cb-text-accent">pH {ph.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={14}
                  step={0.5}
                  value={ph}
                  onChange={(e) => setPh(Number(e.target.value))}
                  className="w-full cb-accent-accent"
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
                    className="p-3 rounded-lg cb-bg-danger-soft border cb-border-danger-soft text-xs space-y-1"
                  >
                    <div className="flex items-center gap-1.5 font-semibold cb-text-danger">
                      <AlertTriangle className="w-4 h-4 cb-text-danger shrink-0" />
                      {c.title}
                    </div>
                    <p className="cb-text-danger leading-relaxed">{c.detail}</p>
                    <p className="cb-text-warn font-medium">建议：{c.suggestion}</p>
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
                          ? 'cb-bg-accent-soft cb-border-accent-soft'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-100">
                          {p.mechanism.nameZh}
                          {p.predictedProductName && (
                            <span className="ml-1.5 font-normal cb-text-success">
                              → {p.predictedProductName}
                            </span>
                          )}
                        </span>
                        <span className="font-mono cb-text-accent font-semibold">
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
                  <div className="flex items-center gap-1.5 text-xs font-semibold cb-text-warn">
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
                    <div className="font-mono cb-text-accent">{selectedPath.mechanism.rateLaw}</div>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-slate-400 font-medium mb-0.5">立体化学规律</div>
                    <div className="text-slate-200">{selectedPath.mechanism.stereochemistry}</div>
                  </div>
                </div>

                <div className="p-2 rounded bg-slate-900 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] space-y-1">
                  <div className="cb-text-kinetics font-medium">前线轨道 (FMO) / 轨道对称性解释</div>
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
              <div className="p-3 rounded-lg cb-bg-kinetics-soft border cb-border-kinetics-soft flex items-center justify-between gap-3">
                <div className="text-xs cb-text-kinetics leading-relaxed">
                  <div className="font-semibold flex items-center gap-1 mb-0.5">
                    <Sparkles className="w-3.5 h-3.5 cb-text-kinetics" />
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
              <div className="text-xs cb-text-accent cb-bg-accent-soft border cb-border-accent-soft rounded px-3 py-1.5">
                {actionMsg}
              </div>
            )}
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
};
