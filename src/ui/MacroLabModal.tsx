import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Beaker,
  Check,
  Copy,
  Download,
  Droplets,
  Flame,
  FlaskConical,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import {
  formatMacroTime,
  simulateMacroProcess,
  type MacroAdditionOrder,
  type MacroApparatusId,
  type MacroProcessSnapshot,
  type MacroTimeScale,
} from '../kernel/macroLabEngine';
import { copyTextToClipboard, saveTextFile } from '../kernel/kernelBridge';
import { deduceUniverseSandboxReaction } from '../kernel/universalReactionSandbox';
import type { CanvasNode, ReactionEdge } from '../kernel/types';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

interface ReactionChoice {
  id: string;
  label: string;
  reactants: CanvasNode[];
  products: CanvasNode[];
  catalysts: CanvasNode[];
  edge: ReactionEdge | null;
}

export const MacroLabModal: React.FC = () => {
  const showMacroLabModal = useWorkspaceStore((s) => s.showMacroLabModal);
  const macroLabNodeIds = useWorkspaceStore((s) => s.macroLabNodeIds);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const doc = useWorkspaceStore((s) => s.doc);
  const selectedNodeIds = useWorkspaceStore((s) => s.selectedNodeIds);
  const sandboxConditions = useWorkspaceStore((s) => s.sandboxConditions);
  const setSandboxConditions = useWorkspaceStore((s) => s.setSandboxConditions);

  const [selectedChoiceId, setSelectedChoiceId] = useState<string>('');
  const [apparatusOverride, setApparatusOverride] = useState<MacroApparatusId | null>(null);
  const [additionOrder, setAdditionOrder] = useState<MacroAdditionOrder>('simultaneous');
  const [timeScale, setTimeScale] = useState<MacroTimeScale>('linear');
  const [scaleMmol, setScaleMmol] = useState<number>(10);
  const [tempOverrideC, setTempOverrideC] = useState<number | null>(null);
  const [frameIdx, setFrameIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playSpeed, setPlaySpeed] = useState<number>(1);
  const [rightTab, setRightTab] = useState<'kinetics' | 'thermo' | 'sop'>('kinetics');
  const [copied, setCopied] = useState<boolean>(false);

  const nodeMap = useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc.nodes]);

  // 枚举画布上所有可模拟的反应（每条反应边 + 当前选中的节点组合）
  const reactionChoices = useMemo<ReactionChoice[]>(() => {
    const list: ReactionChoice[] = [];
    for (const edge of doc.edges) {
      const reactants = edge.reactants.map((r) => nodeMap.get(r.node_id)).filter((n): n is CanvasNode => Boolean(n));
      const products = edge.products.map((p) => nodeMap.get(p.node_id)).filter((n): n is CanvasNode => Boolean(n));
      const catalysts = (edge.catalysts ?? [])
        .map((c) => nodeMap.get(c.node_id))
        .filter((n): n is CanvasNode => Boolean(n));
      if (reactants.length === 0) continue;
      const lhs = reactants.map((r) => r.title).join(' + ');
      const rhs = products.map((p) => p.title).join(' + ');
      const label = edge.step_label || (rhs ? `${lhs} → ${rhs}` : lhs);
      list.push({ id: `edge:${edge.id}`, label, reactants, products, catalysts, edge });
    }
    const selNodes = selectedNodeIds
      .map((id) => nodeMap.get(id))
      .filter((n): n is CanvasNode => Boolean(n));
    if (selNodes.length >= 1) {
      list.push({
        id: 'selection',
        label: `当前选中 (${selNodes.map((n) => n.title).join(' + ')})`,
        reactants: selNodes,
        products: [],
        catalysts: [],
        edge: null,
      });
    } else if (list.length === 0 && doc.nodes.length >= 1) {
      const fallback = doc.nodes.slice(0, Math.min(2, doc.nodes.length));
      list.push({
        id: 'fallback',
        label: fallback.map((n) => n.title).join(' + '),
        reactants: fallback,
        products: [],
        catalysts: [],
        edge: null,
      });
    }
    return list;
  }, [doc.edges, doc.nodes, nodeMap, selectedNodeIds]);

  // 打开弹窗或外部指定节点变化时同步默认选中项
  useEffect(() => {
    if (!showMacroLabModal) return;
    const targetIds = macroLabNodeIds && macroLabNodeIds.length > 0 ? macroLabNodeIds : selectedNodeIds;
    const preferred =
      targetIds.length > 0
        ? reactionChoices.find(
            (c) =>
              c.edge !== null &&
              targetIds.some((id) => c.reactants.some((r) => r.id === id))
          ) ?? reactionChoices.find((c) => c.id === 'selection') ?? reactionChoices[0]
        : reactionChoices[0];
    if (preferred) {
      setSelectedChoiceId(preferred.id);
    }
    setApparatusOverride(null);
    setTempOverrideC(null);
    setFrameIdx(0);
    setIsPlaying(false);
  }, [showMacroLabModal, macroLabNodeIds, selectedNodeIds, reactionChoices.length]);

  const activeChoice = useMemo(
    () => reactionChoices.find((c) => c.id === selectedChoiceId) ?? reactionChoices[0] ?? null,
    [reactionChoices, selectedChoiceId]
  );

  const effectiveConditions = useMemo(() => {
    if (tempOverrideC === null) return sandboxConditions;
    return { ...sandboxConditions, tempK: tempOverrideC + 273.15 };
  }, [sandboxConditions, tempOverrideC]);

  const snapshot = useMemo<MacroProcessSnapshot | null>(() => {
    if (!showMacroLabModal || !activeChoice || activeChoice.reactants.length === 0) return null;
    const autoDeduction =
      activeChoice.products.length === 0
        ? deduceUniverseSandboxReaction(activeChoice.reactants, effectiveConditions)
        : null;
    return simulateMacroProcess({
      reactants: activeChoice.reactants,
      products: activeChoice.products,
      catalysts: activeChoice.catalysts,
      edge: activeChoice.edge,
      deduction: autoDeduction,
      conditions: effectiveConditions,
      scaleMmol,
      apparatusOverride,
      additionOrder,
      timeScale,
    });
  }, [
    showMacroLabModal,
    activeChoice,
    effectiveConditions,
    scaleMmol,
    apparatusOverride,
    additionOrder,
    timeScale,
  ]);

  // 播放循环（平滑按帧推进，结束后自动停止）
  useEffect(() => {
    if (!snapshot) return;
    setFrameIdx((prev) => Math.min(prev, Math.max(0, snapshot.timeline.length - 1)));
  }, [snapshot?.timeline.length]);

  useEffect(() => {
    if (!isPlaying || !snapshot) return;
    const intervalMs = Math.max(40, Math.round(110 / playSpeed));
    const timer = window.setInterval(() => {
      setFrameIdx((prev) => {
        if (prev >= snapshot.timeline.length - 1) {
          setIsPlaying(false);
          return snapshot.timeline.length - 1;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, playSpeed, snapshot]);

  if (!showMacroLabModal) return null;

  const point = snapshot ? snapshot.timeline[Math.min(frameIdx, snapshot.timeline.length - 1)] : null;
  const maxGasMl = snapshot ? Math.max(1, snapshot.timeline[snapshot.timeline.length - 1].gasVolumeMl) : 1;
  const isBubbling = Boolean(snapshot?.gasEvolution && point && point.gasRateMlPerSec > 0.01 && !snapshot.belowThresholdWarning);
  const bubbleIntensity = isBubbling && point ? Math.min(1, point.gasRateMlPerSec / Math.max(0.5, maxGasMl / Math.max(5, snapshot!.totalDurationSec) * 2.5)) : 0;

  const handleCopyEln = async () => {
    if (!snapshot) return;
    await copyTextToClipboard(snapshot.elnMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleExportEln = async () => {
    if (!snapshot) return;
    await saveTextFile(`Carbene_MacroLab_${Date.now()}.md`, 'Markdown 电子实验记录', ['md'], snapshot.elnMarkdown);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={() => setShowMacroLabModal(false)}
    >
      <div
        className="cb-bauhaus-card w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden bg-[var(--cb-surface)] text-[var(--cb-ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <header className="px-4 py-2.5 border-b border-[var(--cb-border)] flex items-center justify-between gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FlaskConical className="w-4 h-4 shrink-0 text-[var(--cb-accent)]" />
            <h2 className="text-sm font-bold truncate">宏观实验过程仿真</h2>
            {reactionChoices.length > 1 && (
              <select
                value={activeChoice?.id ?? ''}
                onChange={(e) => {
                  setSelectedChoiceId(e.target.value);
                  setApparatusOverride(null);
                  setTempOverrideC(null);
                  setFrameIdx(0);
                  setIsPlaying(false);
                }}
                className="cb-input text-xs py-1 px-2 max-w-[260px] truncate"
                title="切换画布上的反应步骤"
              >
                {reactionChoices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {snapshot && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyEln()}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs"
                >
                  {copied ? <Check className="w-3.5 h-3.5 cb-text-success" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? '已复制' : '复制 ELN'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportEln()}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowMacroLabModal(false)}
              className="cb-btn-ghost p-1 rounded"
              title="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {!snapshot || !point ? (
          <div className="p-10 text-center text-sm text-[var(--cb-ink-muted)]">
            请先在画布中放置或框选至少 1 个反应物，再打开宏观实验仿真。
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--cb-border)]">
            {/* 左侧：动态实验装置 + 实时现象仪表 + 时间轴控制器 */}
            <div className="lg:col-span-5 p-4 flex flex-col gap-3">
              {/* 方程式与条件摘要 */}
              <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] px-3 py-2 text-xs">
                <div className="font-semibold text-[var(--cb-ink)] truncate" title={snapshot.equationText}>
                  {snapshot.equationText}
                </div>
                <div className="mt-1 flex items-center gap-2 flex-wrap text-[11px] text-[var(--cb-ink-muted)] font-mono">
                  <span>{snapshot.solventName}</span>
                  <span>·</span>
                  <span>t½ ≈ {snapshot.halfLifeLabel}</span>
                  <span>·</span>
                  <span>ΔG ≈ {snapshot.deltaGKjMol} kJ/mol</span>
                </div>
              </div>

              {snapshot.solventConflictWarning && (
                <div className="rounded-lg border cb-border-danger-soft cb-bg-danger-soft px-3 py-2 text-xs cb-text-danger dark:cb-text-danger flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 cb-text-danger" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">
                      溶剂冲突放热警报：{snapshot.solventConflictWarning.title}
                    </div>
                    <div className="mt-0.5 opacity-90">{snapshot.solventConflictWarning.shortReason}</div>
                    <button
                      type="button"
                      onClick={() => {
                        setSandboxConditions({ solvent: snapshot.solventConflictWarning!.recommendedSolvent });
                        setFrameIdx(0);
                        setIsPlaying(false);
                      }}
                      className="mt-1.5 cb-btn-primary px-2 py-0.5 text-[11px] inline-flex items-center gap-1"
                    >
                      <Droplets className="w-3 h-3" />
                      一键切换至推荐溶剂（{snapshot.solventConflictWarning.recommendedSolventLabel}）
                    </button>
                  </div>
                </div>
              )}

              {snapshot.heterogeneousNote && (
                <div className="rounded-lg border cb-border-accent-soft cb-bg-accent-soft px-3 py-2 text-xs cb-text-accent dark:cb-text-accent flex items-start gap-2">
                  <Beaker className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>{snapshot.heterogeneousNote}</div>
                </div>
              )}

              {snapshot.belowThresholdWarning && !snapshot.solventConflictWarning && (
                <div className="rounded-lg border cb-border-warn-soft cb-bg-warn-soft px-3 py-2 text-xs cb-text-warn dark:cb-text-warn flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div>{snapshot.belowThresholdWarning}</div>
                    {/阈值|升温|氯酸盐/.test(snapshot.belowThresholdWarning) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTempOverrideC(250);
                          setFrameIdx(0);
                        }}
                        className="mt-1.5 cb-btn-primary px-2 py-0.5 text-[11px] inline-flex items-center gap-1"
                      >
                        <Flame className="w-3 h-3" />
                        一键升温至 250 °C 开始催化分解
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 动态装置 SVG（固定深色光学观测背景，避免浅色主题反色淹没玻璃器皿） */}
              <div
                className="relative rounded-xl border border-[var(--cb-border)] p-3 flex items-center justify-center min-h-[250px] overflow-hidden"
                style={{ backgroundColor: '#0f172a' }}
              >
                <style>{`
                  @keyframes cbBubbleRise {
                    0% { transform: translateY(0px); opacity: 0.9; }
                    100% { transform: translateY(-56px); opacity: 0; }
                  }
                  @keyframes cbStirSpin {
                    0%, 100% { transform: scaleX(1); }
                    50% { transform: scaleX(0.25); }
                  }
                  @keyframes cbFlameFlicker {
                    0%, 100% { transform: scaleY(1); opacity: 0.92; }
                    50% { transform: scaleY(1.14); opacity: 1; }
                  }
                  @keyframes cbSwirlFloat {
                    0%, 100% { transform: translate(0px, 0px); }
                    50% { transform: translate(5px, -4px); }
                  }
                  @keyframes cbPhotonPulse {
                    0%, 100% { opacity: 0.34; }
                    50% { opacity: 0.58; }
                  }
                `}</style>
                {snapshot.activeApparatus === 'test_tube_dry' ? (
                  <svg viewBox="0 0 440 220" className="w-full max-w-[440px] h-[220px] mx-auto">
                    {/* 铁架台底座与立柱（规范左侧支撑，距试管口 ~1/3 外壁夹持） */}
                    <rect x="34" y="198" width="96" height="8" rx="2" fill="#475569" stroke="#64748b" strokeWidth="1" />
                    <line x1="62" y1="22" x2="62" y2="198" stroke="#64748b" strokeWidth="4" strokeLinecap="round" />
                    {/* 铁夹十字头与水平夹臂（外夹试管外壁，绝不穿透玻璃管内） */}
                    <rect x="57" y="54" width="10" height="10" rx="1" fill="#334155" stroke="#94a3b8" strokeWidth="1" />
                    <line x1="67" y1="59" x2="180" y2="75" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />
                    {/* 略向下倾斜的硬质玻璃试管（口略低防冷凝水倒流） */}
                    <g transform="rotate(7 156 90)">
                      <path
                        d="M 88 74 L 228 74 L 228 106 L 88 106 A 16 16 0 0 1 88 74 Z"
                        fill="rgba(226,232,240,0.08)"
                        stroke="#cbd5e1"
                        strokeWidth="2.4"
                      />
                      {/* 固体药品粉末层（位于试管闭端底部） */}
                      <path
                        d="M 89 92 Q 118 88 156 94 L 156 104 L 89 104 A 14 14 0 0 1 89 92 Z"
                        fill={point.solutionHex}
                        fillOpacity={0.94}
                      />
                      {/* 外壁弧形铁夹卡爪（距管口约 1/3 处） */}
                      <path d="M 176 70 Q 184 70 184 74 L 184 106 Q 184 110 176 110" fill="none" stroke="#cbd5e1" strokeWidth="3" strokeLinecap="round" />
                      {/* 橡皮塞 */}
                      <rect x="224" y="72" width="13" height="36" rx="2" fill="#334155" stroke="#64748b" strokeWidth="1.2" />
                    </g>
                    {/* 酒精灯（梯形玻璃灯壶 + 液面 + 金属灯芯座 + 正对药品下方加热火焰） */}
                    {snapshot.targetTempC >= 80 && (
                      <g style={{ transformOrigin: '122px 150px', animation: 'cbFlameFlicker 0.6s ease-in-out infinite' }}>
                        <path d="M 122 108 C 132 126 134 139 122 150 C 110 139 112 126 122 108 Z" fill="#f97316" />
                        <path d="M 122 122 C 127 132 128 140 122 148 C 116 140 117 132 122 122 Z" fill="#fde047" />
                      </g>
                    )}
                    <rect x="115" y="148" width="14" height="7" rx="1" fill="#d97706" stroke="#fde68a" strokeWidth="0.8" />
                    <path d="M 106 155 L 138 155 L 146 196 Q 146 202 140 202 L 104 202 Q 98 202 98 196 Z" fill="rgba(226,232,240,0.08)" stroke="#94a3b8" strokeWidth="1.8" />
                    <path d="M 102 174 L 142 174 L 145 196 Q 145 200 140 200 L 104 200 Q 99 200 99 196 Z" fill="rgba(56,189,248,0.28)" />
                    {/* 玻璃导气管（经水面翻过水槽上沿再弯入倒置集气瓶口下） */}
                    <path
                      d="M 237 100 L 266 103 L 266 136 Q 266 142 272 142 L 296 142 L 296 190 Q 296 194 302 194 L 326 194 L 326 184"
                      fill="none"
                      stroke="#cbd5e1"
                      strokeWidth="2.8"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {/* 水槽 */}
                    <rect x="282" y="148" width="116" height="56" rx="4" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" strokeWidth="1.8" />
                    <line x1="284" y1="160" x2="396" y2="160" stroke="#38bdf8" strokeWidth="1" strokeDasharray="3 2" opacity="0.65" />
                    {/* 倒置集气瓶（居中水槽内） */}
                    <path
                      d="M 316 188 L 316 86 Q 316 78 324 78 L 358 78 Q 366 78 366 86 L 366 188"
                      fill="rgba(226,232,240,0.06)"
                      stroke="#cbd5e1"
                      strokeWidth="2.2"
                    />
                    {/* 集气瓶内液面（随产气体积下降） */}
                    {(() => {
                      const gasFill = Math.min(0.86, point.gasVolumeMl / maxGasMl);
                      const waterTop = 86 + gasFill * 86;
                      return (
                        <rect
                          x="318"
                          y={waterTop}
                          width="46"
                          height={Math.max(6, 186 - waterTop)}
                          fill="rgba(56,189,248,0.34)"
                        />
                      );
                    })()}
                    {/* 动态气泡自管口升起 */}
                    {isBubbling &&
                      [0, 1, 2, 3].map((b) => (
                        <circle
                          key={b}
                          cx={326 + (b % 3) * 7}
                          cy={182 - (b % 2) * 6}
                          r={2.4 + (b % 2) * 0.8}
                          fill={snapshot.gasEvolution?.colorHex ?? '#7dd3fc'}
                          style={{
                            animation: `cbBubbleRise ${Math.max(0.5, 1.4 - bubbleIntensity * 0.7)}s linear ${b * 0.25}s infinite`,
                          }}
                        />
                      ))}
                    <text x="341" y="66" textAnchor="middle" fill="#7dd3fc" fontSize="10.5" fontFamily="monospace">
                      {snapshot.gasEvolution ? `${snapshot.gasEvolution.formula} ${point.gasVolumeMl} mL` : '排水集气'}
                    </text>
                    <text x="20" y="214" fill="#94a3b8" fontSize="10" fontFamily="sans-serif">
                      {snapshot.gasEvolution ? '倾斜干烧 · 排水集气' : '固相干烧'}
                    </text>
                  </svg>
                ) : (
                  <svg viewBox="0 0 320 220" className="w-full max-w-[320px] h-[220px]">
                    {/* 控温浴槽（冰浴蓝 / 水浴青 / 油浴橙） */}
                    <rect
                      x="64"
                      y="138"
                      width="132"
                      height="62"
                      rx="8"
                      fill={
                        snapshot.targetTempC <= 5
                          ? 'rgba(56,189,248,0.22)'
                          : snapshot.targetTempC >= 80
                            ? 'rgba(249,115,22,0.22)'
                            : 'rgba(148,163,184,0.14)'
                      }
                      stroke={snapshot.targetTempC <= 5 ? '#38bdf8' : snapshot.targetTempC >= 80 ? '#f97316' : '#64748b'}
                      strokeWidth="1.5"
                    />
                    {/* 烧瓶主体裁剪区 */}
                    <defs>
                      <clipPath id="cbFlaskClip">
                        <circle cx="130" cy="136" r="50" />
                      </clipPath>
                    </defs>
                    {/* 有色气体/蒸气雾（NO2 / Cl2 / HBr） */}
                    {snapshot.gasEvolution?.vaporTint && point.conversionPct > 2 && (
                      <rect
                        x="80"
                        y="60"
                        width="100"
                        height="76"
                        clipPath="url(#cbFlaskClip)"
                        fill={snapshot.gasEvolution.vaporTint}
                        fillOpacity={Math.min(0.85, 0.2 + (point.conversionPct / 100) * 0.65)}
                      />
                    )}
                    {/* 动态变色液相 */}
                    <rect
                      x="78"
                      y="118"
                      width="104"
                      height="70"
                      clipPath="url(#cbFlaskClip)"
                      fill={point.solutionHex}
                      fillOpacity={0.85}
                    />
                    {/* 平滑生长的沉淀层 */}
                    {snapshot.precipitate && point.precipitateLoad > 0.02 && (
                      <rect
                        x="78"
                        y={186 - point.precipitateLoad * 24}
                        width="104"
                        height={point.precipitateLoad * 24 + 4}
                        clipPath="url(#cbFlaskClip)"
                        fill={snapshot.precipitate.colorHex}
                        fillOpacity={Math.min(0.95, 0.35 + point.precipitateLoad * 0.6)}
                      />
                    )}
                    {/* 磁力搅拌子旋转动画 */}
                    <rect
                      x="118"
                      y="174"
                      width="24"
                      height="6"
                      rx="3"
                      fill="#f8fafc"
                      style={{ transformOrigin: '130px 177px', animation: 'cbStirSpin 0.45s linear infinite' }}
                    />
                    {/* 非均相固-液悬浮微粒 */}
                    {snapshot.heterogeneousNote &&
                      [0, 1, 2, 3, 4, 5, 6].map((p) => (
                        <circle
                          key={`het-${p}`}
                          cx={94 + (p % 4) * 20 + (p >= 4 ? 8 : 0)}
                          cy={138 + Math.floor(p / 4) * 20 + (p % 2) * 5}
                          r={2.1 + (p % 2) * 0.7}
                          fill="#f8fafc"
                          fillOpacity="0.82"
                          clipPath="url(#cbFlaskClip)"
                          style={{
                            animation: `cbSwirlFloat ${1.1 + (p % 3) * 0.35}s ease-in-out ${p * 0.14}s infinite`,
                          }}
                        />
                      ))}
                    {/* 光化学反应釜：侧面 LED/汞灯光源 + 波长染色光束 */}
                    {snapshot.activeApparatus === 'photoreactor' && (() => {
                      const beamHex = snapshot.photonInfo?.beamHex ?? '#8b5cf6';
                      return (
                        <g>
                          <rect x="14" y="106" width="24" height="56" rx="5" fill="#1e293b" stroke={beamHex} strokeWidth="2" />
                          <circle cx="26" cy="122" r="4" fill={beamHex} />
                          <circle cx="26" cy="146" r="4" fill={beamHex} />
                          <polygon
                            points="38,112 180,92 180,178 38,156"
                            fill={beamHex}
                            style={{ animation: 'cbPhotonPulse 1.8s ease-in-out infinite' }}
                          />
                          <text x="26" y="176" textAnchor="middle" fill={beamHex} fontSize="9" fontFamily="monospace" fontWeight="bold">
                            {snapshot.photonInfo ? `${snapshot.photonInfo.wavelengthNm}nm` : 'hν'}
                          </text>
                        </g>
                      );
                    })()}
                    {/* 高压釜不锈钢压力表 */}
                    {snapshot.activeApparatus === 'autoclave' && (
                      <g>
                        <rect x="74" y="84" width="112" height="108" rx="14" fill="none" stroke="#94a3b8" strokeWidth="4" strokeDasharray="8 4" />
                        <circle cx="176" cy="54" r="14" fill="#0f172a" stroke="#94a3b8" strokeWidth="2" />
                        <line x1="176" y1="54" x2="184" y2="46" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" />
                        <text x="176" y="79" textAnchor="middle" fill="#fbbf24" fontSize="9" fontFamily="monospace">
                          {snapshot.pressureBar} bar
                        </text>
                      </g>
                    )}
                    {/* 动态气泡 */}
                    {isBubbling &&
                      [0, 1, 2, 3, 4].map((b) => (
                        <circle
                          key={b}
                          cx={104 + b * 13}
                          cy={162 - (b % 2) * 8}
                          r={2.2 + (b % 3) * 0.9}
                          fill={snapshot.gasEvolution?.colorHex ?? '#e0f2fe'}
                          style={{
                            animation: `cbBubbleRise ${Math.max(0.45, 1.3 - bubbleIntensity * 0.7)}s linear ${b * 0.22}s infinite`,
                          }}
                        />
                      ))}
                    {/* 圆底烧瓶玻璃轮廓 */}
                    <circle cx="130" cy="136" r="50" fill="none" stroke="#cbd5e1" strokeWidth="2.5" />
                    <path d="M 116 88 L 116 42 L 144 42 L 144 88" fill="none" stroke="#cbd5e1" strokeWidth="2.5" />
                    {/* 冷凝管（若启用回流） */}
                    {snapshot.activeApparatus === 'reflux_condenser' && (
                      <g>
                        <rect x="119" y="10" width="22" height="34" rx="4" fill="rgba(56,189,248,0.18)" stroke="#38bdf8" strokeWidth="1.5" />
                        <line x1="130" y1="8" x2="130" y2="44" stroke="#cbd5e1" strokeWidth="2" />
                      </g>
                    )}
                    {/* 右侧实时温度计 */}
                    <g>
                      <rect x="218" y="36" width="12" height="140" rx="6" fill="#1e293b" stroke="#64748b" strokeWidth="1.5" />
                      <circle cx="224" cy="182" r="10" fill="#ef4444" />
                      {(() => {
                        const frac = Math.max(0.08, Math.min(1, (point.tempC + 20) / 220));
                        const h = Math.round(frac * 124);
                        return <rect x="221" y={176 - h} width="6" height={h} rx="3" fill="#ef4444" />;
                      })()}
                      <text x="242" y="54" fill="#fca5a5" fontSize="11" fontFamily="monospace" fontWeight="bold">
                        {point.tempC.toFixed(1)} °C
                      </text>
                      {point.ph !== null && (
                        <text x="242" y="76" fill="#93c5fd" fontSize="11" fontFamily="monospace">
                          pH {point.ph.toFixed(2)}
                        </text>
                      )}
                      {snapshot.gasEvolution && (
                        <text x="242" y="98" fill="#7dd3fc" fontSize="10" fontFamily="monospace">
                          {snapshot.gasEvolution.formula} {point.gasVolumeMl} mL
                        </text>
                      )}
                    </g>
                  </svg>
                )}

                {/* 左上角实时现象标签 */}
                <div className="absolute left-2.5 top-2.5 flex flex-col gap-1 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-[var(--cb-surface)] border border-[var(--cb-border)] text-[var(--cb-ink)]">
                    {point.solutionLabel}
                  </span>
                  {snapshot.precipitate && point.precipitateLoad > 0.05 && (
                    <span className="px-2 py-0.5 rounded bg-[var(--cb-surface)] border cb-border-warn-soft cb-text-warn">
                      沉淀：{snapshot.precipitate.formula} ({Math.round(point.precipitateLoad * 100)}%)
                    </span>
                  )}
                  {snapshot.photonInfo && (
                    <span className="px-2 py-0.5 rounded bg-[var(--cb-surface)] border border-[var(--cb-node-border-photon)] text-[var(--cb-node-border-photon)] inline-flex items-center gap-1">
                      <Sun className="w-3 h-3" />
                      hν {snapshot.photonInfo.wavelengthNm} nm · {snapshot.photonInfo.photonEnergyEv} eV
                    </span>
                  )}
                  {snapshot.heterogeneousNote && (
                    <span className="px-2 py-0.5 rounded bg-[var(--cb-surface)] border cb-border-accent-soft cb-text-accent">
                      非均相固-液悬浮
                    </span>
                  )}
                </div>
              </div>

              {/* 自适应动力学时间轴控制器 */}
              <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <span className="font-semibold text-[var(--cb-accent)]">
                    t = {point.timeLabel} / {formatMacroTime(snapshot.totalDurationSec)}
                  </span>
                  <span>
                    转化率 <strong>{point.conversionPct}%</strong>
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={snapshot.timeline.length - 1}
                  step={1}
                  value={frameIdx}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setFrameIdx(Number(e.target.value));
                  }}
                  className="w-full accent-[var(--cb-accent)]"
                />
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (frameIdx >= snapshot.timeline.length - 1) setFrameIdx(0);
                        setIsPlaying((v) => !v);
                      }}
                      className="cb-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {isPlaying ? '暂停' : '播放'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setFrameIdx(0);
                      }}
                      className="cb-btn-secondary p-1.5"
                      title="重置到 t=0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1 text-[11px]">
                    {[0.5, 1, 4].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setPlaySpeed(spd)}
                        className={`px-1.5 py-0.5 rounded font-mono ${
                          playSpeed === spd ? 'cb-major-active font-semibold' : 'cb-btn-secondary'
                        }`}
                      >
                        {spd}×
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setTimeScale((s) => (s === 'linear' ? 'log' : 'linear'))}
                      className="cb-btn-secondary px-2 py-0.5 rounded"
                      title="切换线性/对数时间轴"
                    >
                      {timeScale === 'linear' ? '线性轴' : '对数轴'}
                    </button>
                  </div>
                </div>
              </div>

              {/* 实时实验条件调节 */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--cb-ink-muted)] flex items-center justify-between">
                    <span>目标浴温</span>
                    <strong className="font-mono text-[var(--cb-ink)]">{snapshot.targetTempC} °C</strong>
                  </span>
                  <input
                    type="range"
                    min={-20}
                    max={450}
                    step={5}
                    value={Math.round(snapshot.targetTempC)}
                    onChange={(e) => {
                      setTempOverrideC(Number(e.target.value));
                      setFrameIdx(0);
                    }}
                    className="accent-[var(--cb-accent)]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--cb-ink-muted)] flex items-center justify-between">
                    <span>投料规模</span>
                    <strong className="font-mono text-[var(--cb-ink)]">{scaleMmol} mmol</strong>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={100}
                    step={1}
                    value={scaleMmol}
                    onChange={(e) => setScaleMmol(Number(e.target.value))}
                    className="accent-[var(--cb-accent)]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--cb-ink-muted)]">实验装置</span>
                  <select
                    value={snapshot.activeApparatus}
                    onChange={(e) => setApparatusOverride(e.target.value as MacroApparatusId)}
                    className="cb-input text-xs py-1 px-2"
                  >
                    {snapshot.apparatusOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name}{opt.recommended ? ' ★' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--cb-ink-muted)]">加料方式</span>
                  <select
                    value={additionOrder}
                    onChange={(e) => setAdditionOrder(e.target.value as MacroAdditionOrder)}
                    className="cb-input text-xs py-1 px-2"
                  >
                    <option value="simultaneous">一次性混合投料</option>
                    <option value="dropwise_b_to_a">缓慢滴加控制放热</option>
                    <option value="ice_bath_quench">冰浴控温慢加</option>
                  </select>
                </label>
              </div>
            </div>

            {/* 右侧：实时指标卡 + 多维曲线与 SOP 标签页 */}
            <div className="lg:col-span-7 p-4 flex flex-col gap-3">
              {/* 4 项实时物理读数卡 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] px-2.5 py-2">
                  <div className="text-[10px] text-[var(--cb-ink-muted)] flex items-center gap-1">
                    <Gauge className="w-3 h-3" />转化率 / 理论收率
                  </div>
                  <div className="mt-0.5 text-sm font-mono font-bold">
                    {point.conversionPct}% <span className="text-[11px] font-normal opacity-75">/ {point.yieldPct}%</span>
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] px-2.5 py-2">
                  <div className="text-[10px] text-[var(--cb-ink-muted)] flex items-center gap-1">
                    <Thermometer className="w-3 h-3" />体系实时温度
                  </div>
                  <div className="mt-0.5 text-sm font-mono font-bold">{point.tempC.toFixed(1)} °C</div>
                </div>
                <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] px-2.5 py-2">
                  <div className="text-[10px] text-[var(--cb-ink-muted)] flex items-center gap-1">
                    <Wind className="w-3 h-3" />累计产气体积
                  </div>
                  <div className="mt-0.5 text-sm font-mono font-bold">
                    {snapshot.gasEvolution ? `${point.gasVolumeMl} mL` : '0 mL'}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] px-2.5 py-2">
                  <div className="text-[10px] text-[var(--cb-ink-muted)] flex items-center gap-1">
                    <Beaker className="w-3 h-3" />{point.ph !== null ? '水溶液 pH' : '反应相态'}
                  </div>
                  <div className="mt-0.5 text-sm font-mono font-bold">
                    {point.ph !== null ? point.ph.toFixed(2) : snapshot.isSolidState ? '固相干法' : '有机液相'}
                  </div>
                </div>
              </div>

              {/* 风险警告 */}
              {snapshot.hazardWarnings.length > 0 && (
                <div className="rounded-lg border cb-border-danger-soft cb-bg-danger-soft px-3 py-2 text-xs cb-text-danger dark:cb-text-danger space-y-1">
                  {snapshot.hazardWarnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* 右侧分栏 Tab */}
              <div className="flex items-center gap-1 border-b border-[var(--cb-border)] pb-1.5 text-xs">
                {[
                  { id: 'kinetics', label: '物种摩尔演化 n(t)' },
                  { id: 'thermo', label: '温度 T(t) · 产气 V(t)' },
                  { id: 'sop', label: '现象日志 & 后处理 SOP' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRightTab(t.id as 'kinetics' | 'thermo' | 'sop')}
                    className={`px-2.5 py-1 rounded font-medium ${
                      rightTab === t.id ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {rightTab === 'kinetics' && (
                <div className="flex flex-col gap-3">
                  {/* 多物种摩尔曲线 SVG */}
                  <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] p-3">
                    {(() => {
                      const W = 520;
                      const H = 175;
                      const padL = 38;
                      const padR = 14;
                      const padT = 14;
                      const padB = 24;
                      const maxMmol = Math.max(
                        1,
                        ...snapshot.species.map((s) =>
                          Math.max(s.initialMmol, ...snapshot.timeline.map((pt) => pt.speciesMmol[s.id] ?? 0))
                        )
                      );
                      const xOf = (idx: number) => padL + (idx / (snapshot.timeline.length - 1)) * (W - padL - padR);
                      const yOf = (val: number) => H - padB - (val / maxMmol) * (H - padT - padB);
                      const playX = xOf(frameIdx);
                      return (
                        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[175px]">
                          {[0, 0.5, 1].map((f) => {
                            const y = yOf(maxMmol * f);
                            return (
                              <g key={f}>
                                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="currentColor" strokeOpacity="0.12" />
                                <text x={padL - 5} y={y + 3} textAnchor="end" fontSize="9" fill="currentColor" opacity="0.6" fontFamily="monospace">
                                  {(maxMmol * f).toFixed(0)}
                                </text>
                              </g>
                            );
                          })}
                          {snapshot.species.map((sp) => {
                            const d = snapshot.timeline
                              .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(idx).toFixed(1)} ${yOf(pt.speciesMmol[sp.id] ?? 0).toFixed(1)}`)
                              .join(' ');
                            return (
                              <path
                                key={sp.id}
                                d={d}
                                fill="none"
                                stroke={sp.colorHex}
                                strokeWidth={sp.role === 'catalyst' ? 1.5 : 2.2}
                                strokeDasharray={sp.role === 'catalyst' ? '4 3' : undefined}
                              />
                            );
                          })}
                          <line x1={playX} y1={padT} x2={playX} y2={H - padB} stroke="var(--cb-accent)" strokeWidth="1.5" strokeDasharray="3 2" />
                          <text x={padL} y={H - 6} fontSize="9" fill="currentColor" opacity="0.6" fontFamily="monospace">0</text>
                          <text x={W - padR} y={H - 6} textAnchor="end" fontSize="9" fill="currentColor" opacity="0.6" fontFamily="monospace">
                            {formatMacroTime(snapshot.totalDurationSec)}
                          </text>
                        </svg>
                      );
                    })()}
                  </div>

                  {/* 当前时刻各物种实时摩尔数表 */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    {snapshot.species.map((sp) => (
                      <div
                        key={sp.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[var(--cb-border)] bg-[var(--cb-surface)]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: sp.colorHex }} />
                          <span className="truncate font-medium">{sp.name}</span>
                          <span className="text-[10px] opacity-65 font-mono shrink-0">
                            {sp.role === 'reactant' ? '反应物' : sp.role === 'product' ? '产物' : '催化剂'}
                          </span>
                        </div>
                        <span className="font-mono font-semibold shrink-0">
                          {(point.speciesMmol[sp.id] ?? 0).toFixed(2)} mmol
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {rightTab === 'thermo' && (
                <div className="flex flex-col gap-3">
                  <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] p-3">
                    {(() => {
                      const W = 520;
                      const H = 185;
                      const padL = 42;
                      const padR = 44;
                      const padT = 16;
                      const padB = 24;
                      const temps = snapshot.timeline.map((p) => p.tempC);
                      const minT = Math.min(...temps) - 5;
                      const maxT = Math.max(...temps) + 5;
                      const xOf = (idx: number) => padL + (idx / (snapshot.timeline.length - 1)) * (W - padL - padR);
                      const yOfT = (v: number) => H - padB - ((v - minT) / Math.max(1, maxT - minT)) * (H - padT - padB);
                      const yOfG = (v: number) => H - padB - (v / maxGasMl) * (H - padT - padB);
                      const tPath = snapshot.timeline
                        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOfT(pt.tempC).toFixed(1)}`)
                        .join(' ');
                      const gPath = snapshot.timeline
                        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOfG(pt.gasVolumeMl).toFixed(1)}`)
                        .join(' ');
                      const playX = xOf(frameIdx);
                      return (
                        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[185px]">
                          <path d={tPath} fill="none" stroke="#ef4444" strokeWidth="2.4" />
                          {snapshot.gasEvolution && (
                            <path d={gPath} fill="none" stroke="#38bdf8" strokeWidth="2.2" strokeDasharray="5 3" />
                          )}
                          <line x1={playX} y1={padT} x2={playX} y2={H - padB} stroke="var(--cb-accent)" strokeWidth="1.5" strokeDasharray="3 2" />
                          <text x={padL - 4} y={padT + 6} textAnchor="end" fontSize="9" fill="#ef4444" fontFamily="monospace">{Math.round(maxT)}°C</text>
                          <text x={padL - 4} y={H - padB} textAnchor="end" fontSize="9" fill="#ef4444" fontFamily="monospace">{Math.round(minT)}°C</text>
                          {snapshot.gasEvolution && (
                            <>
                              <text x={W - padR + 4} y={padT + 6} fontSize="9" fill="#38bdf8" fontFamily="monospace">{Math.round(maxGasMl)}mL</text>
                              <text x={W - padR + 4} y={H - padB} fontSize="9" fill="#38bdf8" fontFamily="monospace">0mL</text>
                            </>
                          )}
                          <text x={padL} y={H - 6} fontSize="9" fill="currentColor" opacity="0.6" fontFamily="monospace">红实线: T(t) · 蓝虚线: V_gas(t)</text>
                        </svg>
                      );
                    })()}
                  </div>
                  <div className="text-xs space-y-1">
                    {snapshot.phenomenaBullets.map((b, i) => (
                      <div key={i} className="px-2.5 py-1.5 rounded bg-[var(--cb-surface-alt)] border border-[var(--cb-border)]">
                        {b}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {rightTab === 'sop' && (
                <div className="flex flex-col gap-3 text-xs">
                  <div>
                    <div className="font-semibold mb-1.5">时间轴现象日志</div>
                    <div className="space-y-1.5">
                      {snapshot.eventLog.map((ev, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-2 px-2.5 py-1.5 rounded border border-[var(--cb-border)] bg-[var(--cb-surface-alt)]"
                        >
                          <span className="font-mono font-semibold text-[var(--cb-accent)] shrink-0 min-w-[54px]">
                            {ev.timeLabel}
                          </span>
                          <span>{ev.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="font-semibold mb-1.5">推荐后处理与纯化 SOP</div>
                    <div className="space-y-1.5">
                      {snapshot.workupSteps.map((w) => (
                        <div
                          key={w.step}
                          className="px-2.5 py-2 rounded border border-[var(--cb-border)] bg-[var(--cb-surface)]"
                        >
                          <div className="font-semibold">
                            {w.step}. {w.title}
                          </div>
                          <div className="mt-0.5 text-[var(--cb-ink-muted)]">{w.detail}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
