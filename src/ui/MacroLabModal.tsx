import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Beaker,
  Check,
  Copy,
  Flame,
  FlaskConical,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Thermometer,
  X,
} from 'lucide-react';
import {
  generateMacroElnProcedure,
  MACRO_APPARATUS_SPECS,
  simulateMacroProcess,
  simulateMacroWorkup,
  type MacroAdditionOrder,
  type MacroApparatusId,
  type MacroExtractSolvent,
  type MacroQuenchReagent,
} from '../kernel/macroLabEngine';
import {
  deduceUniverseSandboxReaction,
  normalizeSandboxConditions,
  type SandboxSolvent,
} from '../kernel/universalReactionSandbox';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

const SOLVENT_OPTIONS: Array<{ id: SandboxSolvent; label: string }> = [
  { id: 'water', label: '水 (H₂O)' },
  { id: 'protic_alcohol', label: '乙醇/甲醇' },
  { id: 'dmf', label: 'DMF' },
  { id: 'dmso', label: 'DMSO' },
  { id: 'acetonitrile', label: '乙腈 (MeCN)' },
  { id: 'anhydrous_thf', label: '无水 THF' },
  { id: 'dcm', label: '二氯甲烷 (DCM)' },
  { id: 'toluene', label: '甲苯 (Toluene)' },
  { id: 'neat', label: '无溶剂 (Neat)' },
];

export const MacroLabModal: React.FC = () => {
  const showMacroLabModal = useWorkspaceStore((s) => s.showMacroLabModal);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const macroLabNodeIds = useWorkspaceStore((s) => s.macroLabNodeIds);
  const sandboxConditions = useWorkspaceStore((s) => s.sandboxConditions);
  const doc = useWorkspaceStore((s) => s.doc);
  const selectedNodeIds = useWorkspaceStore((s) => s.selectedNodeIds);

  const [tab, setTab] = useState<'process' | 'workup'>('process');
  const [apparatus, setApparatus] = useState<MacroApparatusId>('round_bottom_flask');
  const [additionOrder, setAdditionOrder] = useState<MacroAdditionOrder>('all_at_once');
  const [solvent, setSolvent] = useState<SandboxSolvent>('neat');
  const [tempC, setTempC] = useState<number>(25);
  const [pressureAtm, setPressureAtm] = useState<number>(1.0);
  const [scaleMmol, setScaleMmol] = useState<number>(10);
  const [elapsedMinutes, setElapsedMinutes] = useState<number>(30);
  const [playing, setPlaying] = useState<boolean>(false);
  const [customNodeIds, setCustomNodeIds] = useState<string[] | null>(null);

  const [quench, setQuench] = useState<MacroQuenchReagent>('sat_nahco3');
  const [extractSolvent, setExtractSolvent] = useState<MacroExtractSolvent>('etoac');
  const [copiedSop, setCopiedSop] = useState<boolean>(false);

  // 打开宏观实验时同步当前反应的条件与精确入瓶物种（绝不把画布上无关物质一股脑塞进烧瓶）
  useEffect(() => {
    if (!showMacroLabModal) return;
    setSolvent(sandboxConditions.solvent ?? 'neat');
    setTempC(Math.round(((sandboxConditions.tempK ?? 298.15) - 273.15) * 10) / 10);
    setPressureAtm(sandboxConditions.pressureAtm ?? 1.0);
    if (macroLabNodeIds && macroLabNodeIds.length > 0) {
      setCustomNodeIds(macroLabNodeIds);
    } else if (selectedNodeIds.length > 0) {
      setCustomNodeIds(selectedNodeIds.slice(0, 6));
    } else {
      setCustomNodeIds(null);
    }
  }, [showMacroLabModal, macroLabNodeIds, selectedNodeIds, sandboxConditions.solvent, sandboxConditions.tempK, sandboxConditions.pressureAtm]);

  // 严格只使用当前反应绑定物种 / 用户勾选物种（避免误抓整张画布无关试剂）
  const reactants = useMemo(() => {
    const activeIds = customNodeIds ?? (macroLabNodeIds && macroLabNodeIds.length > 0 ? macroLabNodeIds : selectedNodeIds);
    if (activeIds.length > 0) {
      const idSet = new Set(activeIds);
      const picked = doc.nodes.filter((n) => idSet.has(n.id));
      if (picked.length > 0) return picked.slice(0, 6);
    }
    return doc.nodes.slice(0, 2);
  }, [doc.nodes, customNodeIds, macroLabNodeIds, selectedNodeIds]);

  useEffect(() => {
    if (!showMacroLabModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowMacroLabModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showMacroLabModal, setShowMacroLabModal]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setElapsedMinutes((prev) => {
        if (prev >= 240) {
          setPlaying(false);
          return 240;
        }
        return prev + 5;
      });
    }, 220);
    return () => window.clearInterval(id);
  }, [playing]);

  const conditions = useMemo(
    () =>
      normalizeSandboxConditions({
        solvent,
        tempK: tempC + 273.15,
        pressureAtm,
        enableStage2Verify: false,
      }),
    [solvent, tempC, pressureAtm]
  );

  const deduction = useMemo(() => {
    if (reactants.length < 2) return null;
    try {
      return deduceUniverseSandboxReaction(reactants, conditions);
    } catch {
      return null;
    }
  }, [reactants, conditions]);

  const snapshot = useMemo(
    () =>
      simulateMacroProcess({
        reactants,
        conditions,
        deduction,
        apparatus,
        additionOrder,
        elapsedMinutes,
        scaleMmol,
      }),
    [reactants, conditions, deduction, apparatus, additionOrder, elapsedMinutes, scaleMmol]
  );

  const workup = useMemo(
    () => simulateMacroWorkup(reactants, deduction, quench, extractSolvent),
    [reactants, deduction, quench, extractSolvent]
  );

  const sopText = useMemo(
    () =>
      generateMacroElnProcedure(
        reactants,
        snapshot,
        workup,
        additionOrder,
        elapsedMinutes,
        scaleMmol
      ),
    [reactants, snapshot, workup, additionOrder, elapsedMinutes, scaleMmol]
  );

  if (!showMacroLabModal) return null;

  const handleCopySop = async () => {
    try {
      await navigator.clipboard.writeText(sopText);
      setCopiedSop(true);
      window.setTimeout(() => setCopiedSop(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Build kinetics SVG polyline
  const curveW = 320;
  const curveH = 110;
  const padL = 32;
  const padB = 20;
  const plotW = curveW - padL - 12;
  const plotH = curveH - padB - 12;
  const polyPoints = snapshot.kineticsCurve
    .map((pt) => {
      const x = padL + (pt.minutes / 240) * plotW;
      const y = 12 + (1 - pt.conversionPct / 100) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const curX = padL + (Math.min(240, elapsedMinutes) / 240) * plotW;
  const curY = 12 + (1 - snapshot.conversionPct / 100) * plotH;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={() => setShowMacroLabModal(false)}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FlaskConical className="w-5 h-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100 truncate">
                宏观实验过程模拟器（Macro Lab · v0.7）
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                烧瓶现象演化 · Eyring 动力学时间轴 · 酸碱分液后处理（Workup）· 标准 ELN 操作规程
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('process')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  tab === 'process' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                反应过程与现象
              </button>
              <button
                type="button"
                onClick={() => setTab('workup')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  tab === 'workup' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                后处理（Workup）与 ELN
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowMacroLabModal(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              aria-label="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Live Animated Flask Apparatus */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex flex-col items-center">
              <div className="w-full flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-slate-200">{snapshot.apparatus.nameZh}</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-slate-700 bg-slate-900 text-slate-200 font-mono text-[11px]">
                  <Thermometer className="w-3 h-3 text-amber-400" />
                  {snapshot.tempC} °C · {snapshot.pressureAtm} atm
                </span>
              </div>

              {/* Virtual Flask SVG */}
              <svg viewBox="0 0 260 270" className="w-full max-w-[260px] h-auto select-none">
                <defs>
                  <clipPath id="macroFlaskClip">
                    <circle cx="130" cy="182" r="64" />
                  </clipPath>
                </defs>

                {/* Reflux Condenser */}
                {apparatus === 'reflux_condenser' && (
                  <g stroke="#64748B" strokeWidth="2" fill="none">
                    <rect x="114" y="16" width="32" height="82" rx="6" fill="#E2E8F0" fillOpacity="0.12" />
                    <path d="M122 24 C138 32, 122 44, 138 52 C122 60, 138 72, 122 82" stroke="#38BDF8" strokeWidth="1.6" />
                    <line x1="100" y1="30" x2="114" y2="30" />
                    <line x1="146" y1="84" x2="160" y2="84" />
                  </g>
                )}

                {/* Dropping Funnel */}
                {apparatus === 'dropping_funnel' && (
                  <g stroke="#64748B" strokeWidth="2" fill="none">
                    <path d="M114 20 L146 20 L138 74 L122 74 Z" fill="#93C5FD" fillOpacity="0.28" />
                    <line x1="130" y1="74" x2="130" y2="108" />
                    <circle cx="130" cy="86" r="4" fill="#64748B" />
                    <circle cx="130" cy="122" r="2.5" fill="#38BDF8" />
                  </g>
                )}

                {/* Schlenk Inert Gas Manifold */}
                {apparatus === 'schlenk_inert' && (
                  <g>
                    <line x1="144" y1="98" x2="210" y2="70" stroke="#64748B" strokeWidth="2.5" />
                    <rect x="192" y="54" width="52" height="20" rx="5" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.2" />
                    <text x="218" y="68" textAnchor="middle" fill="#7DD3FC" fontSize="10" fontWeight="700">
                      N₂ / Ar
                    </text>
                  </g>
                )}

                {/* Autoclave Jacket */}
                {apparatus === 'autoclave' && (
                  <g>
                    <rect
                      x="54"
                      y="104"
                      width="152"
                      height="152"
                      rx="18"
                      fill="none"
                      stroke="#94A3B8"
                      strokeWidth="3"
                      strokeDasharray="6 4"
                    />
                    <text x="130" y="96" textAnchor="middle" fill="#94A3B8" fontSize="10" fontWeight="700">
                      高压釜耐压腔（≤150 atm）
                    </text>
                  </g>
                )}

                {/* Flask Neck */}
                <rect
                  x="116"
                  y="94"
                  width="28"
                  height="32"
                  fill="#94A3B8"
                  fillOpacity="0.08"
                  stroke="#94A3B8"
                  strokeWidth="2.2"
                />

                {/* Liquid Layers inside Flask */}
                <g clipPath="url(#macroFlaskClip)">
                  {snapshot.layers.length === 1 ? (
                    <rect
                      x="60"
                      y="162"
                      width="140"
                      height="92"
                      fill={snapshot.layers[0].colorHex}
                      fillOpacity="0.82"
                    />
                  ) : (
                    <>
                      {/* Top phase */}
                      <rect
                        x="60"
                        y="156"
                        width="140"
                        height="36"
                        fill={snapshot.layers[0].colorHex}
                        fillOpacity="0.82"
                      />
                      {/* Bottom phase */}
                      <rect
                        x="60"
                        y="192"
                        width="140"
                        height="62"
                        fill={snapshot.layers[1].colorHex}
                        fillOpacity="0.88"
                      />
                      <line x1="60" y1="192" x2="200" y2="192" stroke="#475569" strokeWidth="1" strokeDasharray="3 2" />
                    </>
                  )}

                  {/* Precipitate Sediment */}
                  {snapshot.precipitate.present && (
                    <ellipse
                      cx="130"
                      cy="238"
                      rx="42"
                      ry="11"
                      fill={snapshot.precipitate.colorHex}
                      stroke="#64748B"
                      strokeWidth="0.8"
                    />
                  )}

                  {/* Gas Bubbles / Mist */}
                  {snapshot.gasEvolution.present && (
                    <g fill="none" stroke={snapshot.gasEvolution.colorHex} strokeWidth="1.5">
                      <circle cx="108" cy="205" r="3.5" />
                      <circle cx="126" cy="184" r="4.5" />
                      <circle cx="146" cy="196" r="3" />
                      <circle cx="136" cy="168" r="2.8" />
                      {snapshot.gasEvolution.intensity === 'violent' && (
                        <>
                          <circle cx="118" cy="150" r="4" />
                          <circle cx="142" cy="144" r="3.5" />
                        </>
                      )}
                    </g>
                  )}

                  {/* Magnetic Stir Bar */}
                  <rect x="115" y="232" width="30" height="7" rx="3.5" fill="#F8FAFC" stroke="#475569" strokeWidth="1.2" />
                </g>

                {/* Flask Bulb Outline */}
                <circle cx="130" cy="182" r="64" fill="none" stroke="#94A3B8" strokeWidth="2.5" />

                {/* Heating Mantle / Bath Indicator */}
                <path
                  d="M74 248 Q130 264 186 248"
                  fill="none"
                  stroke={tempC >= 55 ? '#F97316' : tempC <= 5 ? '#38BDF8' : '#64748B'}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <text x="130" y="266" textAnchor="middle" fill="#94A3B8" fontSize="10">
                  {tempC >= 55 ? '油浴 / 加热套控温' : tempC <= 5 ? '冰水浴 / 低温冷浴' : '室温磁力搅拌'}
                </text>
              </svg>

              {/* Key Quantitative Readout Pills */}
              <div className="w-full grid grid-cols-3 gap-2 mt-2 text-center">
                <div className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                  <div className="text-[10px] text-slate-400">当前转化率</div>
                  <div className="text-sm font-bold text-emerald-400 font-mono">
                    {snapshot.conversionPct.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                  <div className="text-[10px] text-slate-400">ΔG / ΔG‡</div>
                  <div className="text-xs font-bold text-slate-100 font-mono">
                    {snapshot.deltaGKjMol !== null ? `${snapshot.deltaGKjMol.toFixed(0)}` : '—'} /{' '}
                    {snapshot.deltaGDaggerKjMol !== null ? `${snapshot.deltaGDaggerKjMol.toFixed(0)}` : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                  <div className="text-[10px] text-slate-400">绝热温升 ΔT</div>
                  <div
                    className={`text-sm font-bold font-mono ${
                      snapshot.thermalRisk === 'danger'
                        ? 'text-rose-400'
                        : snapshot.thermalRisk === 'caution'
                          ? 'text-amber-400'
                          : 'text-sky-400'
                    }`}
                  >
                    +{snapshot.adiabaticTempRiseK.toFixed(1)} K
                  </div>
                </div>
              </div>
            </div>

            {/* Active Reactants Summary */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
              <div className="font-semibold text-slate-200 mb-1.5 flex items-center gap-1.5">
                <Beaker className="w-3.5 h-3.5 text-sky-400" />
                当前入瓶物质（{reactants.length} 种）
              </div>
              {reactants.length < 2 ? (
                <div className="text-slate-400">
                  画布上至少需要 2 个分子节点才可推演双/多组分反应；当前仅展示单组分介质外观。
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {reactants.map((r) => (
                    <span
                      key={r.id}
                      className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-200 text-[11px]"
                    >
                      {r.title}
                    </span>
                  ))}
                </div>
              )}
              {deduction && (
                <div className="mt-2 pt-2 border-t border-slate-800 text-[11px] text-slate-300 leading-relaxed">
                  <span className="font-semibold text-sky-300">{deduction.title}</span>
                </div>
              )}
            </div>
          </div>

          {/* Right: Controls & Tabbed Simulation */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            {tab === 'process' ? (
              <>
                {/* Apparatus & Condition Controls */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="flex flex-col gap-1">
                      <span className="text-slate-400 font-medium">实验装置</span>
                      <select
                        value={apparatus}
                        onChange={(e) => setApparatus(e.target.value as MacroApparatusId)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                      >
                        {Object.values(MACRO_APPARATUS_SPECS).map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.nameZh}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-slate-400 font-medium">投料顺序</span>
                      <select
                        value={additionOrder}
                        onChange={(e) => setAdditionOrder(e.target.value as MacroAdditionOrder)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                      >
                        <option value="all_at_once">一次性混合投料</option>
                        <option value="dropwise_a_to_b">恒压滴液漏斗：A 缓慢滴入 B</option>
                        <option value="dropwise_b_to_a">恒压滴液漏斗：B 缓慢滴入 A</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-slate-400 font-medium">反应溶剂</span>
                      <select
                        value={solvent}
                        onChange={(e) => setSolvent(e.target.value as SandboxSolvent)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                      >
                        {SOLVENT_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-slate-400 font-medium">投料规模（mmol）：{scaleMmol}</span>
                      <input
                        type="range"
                        min={1}
                        max={200}
                        step={1}
                        value={scaleMmol}
                        onChange={(e) => setScaleMmol(Number(e.target.value))}
                        className="accent-sky-500"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="flex flex-col gap-1">
                      <span className="text-slate-400 font-medium">
                        反应温度：{tempC} °C（{(tempC + 273.15).toFixed(1)} K）
                      </span>
                      <input
                        type="range"
                        min={-78}
                        max={220}
                        step={1}
                        value={tempC}
                        onChange={(e) => setTempC(Number(e.target.value))}
                        className="accent-amber-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-slate-400 font-medium">反应压力：{pressureAtm} atm</span>
                      <input
                        type="range"
                        min={0.1}
                        max={50}
                        step={0.1}
                        value={pressureAtm}
                        onChange={(e) => setPressureAtm(Number(e.target.value))}
                        className="accent-emerald-500"
                      />
                    </label>
                  </div>
                </div>

                {/* Time-Resolved Kinetics Curve */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-200">
                      动力学转化曲线（0 → 240 min · 半衰期 {snapshot.halfLifeLabel}）
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPlaying((p) => !p)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-slate-900 text-xs text-slate-200 hover:bg-slate-800"
                      >
                        {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        {playing ? '暂停' : '演化'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlaying(false);
                          setElapsedMinutes(0);
                        }}
                        className="p-1 rounded border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
                        title="重置时间轴"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <svg viewBox={`0 0 ${curveW} ${curveH}`} className="w-full h-28">
                    <line x1={padL} y1={12} x2={padL} y2={12 + plotH} stroke="#475569" strokeWidth="1" />
                    <line
                      x1={padL}
                      y1={12 + plotH}
                      x2={padL + plotW}
                      y2={12 + plotH}
                      stroke="#475569"
                      strokeWidth="1"
                    />
                    <text x="6" y="16" fill="#94A3B8" fontSize="9">
                      100%
                    </text>
                    <text x="14" y={12 + plotH} fill="#94A3B8" fontSize="9">
                      0%
                    </text>
                    <text x={padL} y={curveH - 4} fill="#94A3B8" fontSize="9">
                      0 min
                    </text>
                    <text x={padL + plotW - 30} y={curveH - 4} fill="#94A3B8" fontSize="9">
                      240 min
                    </text>
                    <polyline
                      fill="none"
                      stroke="#38BDF8"
                      strokeWidth="2.2"
                      points={polyPoints}
                    />
                    <line x1={curX} y1={12} x2={curX} y2={12 + plotH} stroke="#F59E0B" strokeWidth="1" strokeDasharray="3 2" />
                    <circle cx={curX} cy={curY} r="4" fill="#F59E0B" />
                  </svg>

                  <div className="mt-1 flex items-center gap-3 text-xs">
                    <span className="text-slate-400 shrink-0">时间：{elapsedMinutes} min</span>
                    <input
                      type="range"
                      min={0}
                      max={240}
                      step={1}
                      value={elapsedMinutes}
                      onChange={(e) => setElapsedMinutes(Number(e.target.value))}
                      className="flex-1 accent-sky-500"
                    />
                  </div>
                </div>

                {/* Macroscopic Phenomena & Safety Alerts */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2 text-xs">
                  <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    宏观实验现象预测
                  </div>
                  <ul className="space-y-1 text-slate-300 list-disc pl-4">
                    {snapshot.phenomenaBullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                  {snapshot.safetyAlerts.length > 0 && (
                    <div className="mt-2 rounded-lg border border-rose-500/40 bg-rose-950/40 p-2.5 space-y-1">
                      <div className="font-semibold text-rose-300 flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        安全与装置风险提示
                      </div>
                      {snapshot.safetyAlerts.map((al, i) => (
                        <div key={i} className="text-rose-200 flex items-start gap-1.5">
                          <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                          <span>{al}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                {/* Workup Controls */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400 font-medium">淬灭 / 洗涤水相</span>
                    <select
                      value={quench}
                      onChange={(e) => setQuench(e.target.value as MacroQuenchReagent)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                    >
                      <option value="sat_nahco3">饱和 NaHCO₃ 水溶液 (pH ≈ 8.3)</option>
                      <option value="sat_nh4cl">饱和 NH₄Cl 水溶液 (pH ≈ 5.2)</option>
                      <option value="water">去离子水 (pH ≈ 7.0)</option>
                      <option value="hcl_1m">1 M 稀盐酸洗涤 (pH ≈ 1.0)</option>
                      <option value="naoh_1m">1 M 稀 NaOH 洗涤 (pH ≈ 13.0)</option>
                      <option value="none">不淬灭（直接浓缩）</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400 font-medium">分液萃取有机相</span>
                    <select
                      value={extractSolvent}
                      onChange={(e) => setExtractSolvent(e.target.value as MacroExtractSolvent)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                    >
                      <option value="etoac">乙酸乙酯 (EtOAc · 上层)</option>
                      <option value="dcm">二氯甲烷 (DCM · 下层)</option>
                      <option value="toluene">甲苯 (Toluene · 上层)</option>
                      <option value="ether">乙醚 (Et₂O · 上层)</option>
                    </select>
                  </label>
                </div>

                {/* Separatory Funnel Layer Indicator & Partition Table */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200">
                      分液漏斗相分配（pH ≈ {workup.aqueousPh.toFixed(1)}）
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {workup.topLayerLabel} ｜ {workup.bottomLayerLabel}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1.5 pr-2">组分</th>
                          <th className="py-1.5 pr-2">LogP / LogD</th>
                          <th className="py-1.5 pr-2">有机相</th>
                          <th className="py-1.5 pr-2">水相</th>
                          <th className="py-1.5">归属说明</th>
                        </tr>
                      </thead>
                      <tbody>
                        {workup.partitions.map((p, idx) => (
                          <tr key={idx} className="border-b border-slate-800/60 text-slate-200">
                            <td className="py-1.5 pr-2 font-medium">
                              {p.title} <span className="text-slate-400">({p.formula})</span>
                            </td>
                            <td className="py-1.5 pr-2 font-mono">
                              {p.estimatedLogP.toFixed(1)} / {p.estimatedLogD.toFixed(1)}
                            </td>
                            <td className="py-1.5 pr-2 font-mono text-emerald-400">{p.organicSharePct}%</td>
                            <td className="py-1.5 pr-2 font-mono text-sky-400">{p.aqueousSharePct}%</td>
                            <td className="py-1.5 text-slate-400">{p.note}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Standard ELN Procedure Output */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">自动生成标准 ELN 实验步骤（SOP）</span>
                    <button
                      type="button"
                      onClick={() => void handleCopySop()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                    >
                      {copiedSop ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedSop ? '已复制 SOP' : '复制 ELN 步骤'}
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-300 bg-slate-900/80 border border-slate-800 rounded-lg p-2.5">
                    {sopText}
                  </pre>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
