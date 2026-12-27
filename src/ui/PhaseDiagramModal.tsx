import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Flame,
  Gauge,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  Waves,
  X,
} from 'lucide-react';
import { CbDotText } from './CbChip';
import {
  estimateVbtSaltThermoWasm,
  sweepInorganicEquilibrium,
  type InorganicSweepResult,
  type WasmVbtSaltEstimate,
} from '../kernel/kernelBridge';
import {
  POURBAIX_ELEMENTS,
  THERMO_SWEEP_PRESETS,
  computePourbaixDiagram,
  queryPourbaixPoint,
  simulateOfflineThermoSweep,
  type PourbaixDomain,
} from '../kernel/phaseDiagramEngine';
import { computeSummary } from '../kernel/localKernel';
import { computeThermoKinetics } from '../kernel/physChemEngine';
import { formatDisplayFormulaSubscript } from '../kernel/physicalStateEngine';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

const SERIES_COLORS = ['#0284c7', '#16a34a', '#ea580c', '#9333ea', '#e11d48', '#0d9488'];

const DOMAIN_COLORS: Record<PourbaixDomain, { fill: string; label: string }> = {
  immunity: { fill: 'rgba(22, 163, 74, 0.28)', label: '免疫区' },
  passivation: { fill: 'rgba(2, 132, 199, 0.28)', label: '钝化区' },
  corrosion: { fill: 'rgba(220, 38, 38, 0.25)', label: '腐蚀区' },
};

export const PhaseDiagramModal: React.FC = () => {
  const showPhaseModal = useWorkspaceStore((s) => s.showPhaseModal);
  const setShowPhaseModal = useWorkspaceStore((s) => s.setShowPhaseModal);
  const doc = useWorkspaceStore((s) => s.doc);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);

  const [tab, setTab] = useState<'thermo' | 'pourbaix' | 'kinetics' | 'vbt'>('thermo');
  // Jenkins–Glasser VBT state
  const [vbtSaltFormula, setVbtSaltFormula] = useState('S19(AsF6)2');
  const [vbtCatFormula, setVbtCatFormula] = useState('S19');
  const [vbtCatCharge, setVbtCatCharge] = useState(2);
  const [vbtCatCount, setVbtCatCount] = useState(1);
  const [vbtCatGasHf, setVbtCatGasHf] = useState('1520');
  const [vbtAnFormula, setVbtAnFormula] = useState('AsF6');
  const [vbtAnCharge, setVbtAnCharge] = useState(-1);
  const [vbtAnCount, setVbtAnCount] = useState(2);
  const [vbtAnGasHf, setVbtAnGasHf] = useState('-1750');
  const [vbtResult, setVbtResult] = useState<WasmVbtSaltEstimate | null>(null);
  const [vbtBusy, setVbtBusy] = useState(false);

  const runVbtEstimate = async (override?: {
    salt: string;
    cf: string; cc: number; cn: number; chf: string;
    af: string; ac: number; an: number; ahf: string;
  }) => {
    const p = override ?? {
      salt: vbtSaltFormula,
      cf: vbtCatFormula, cc: vbtCatCharge, cn: vbtCatCount, chf: vbtCatGasHf,
      af: vbtAnFormula, ac: vbtAnCharge, an: vbtAnCount, ahf: vbtAnGasHf,
    };
    setVbtBusy(true);
    try {
      const catHf = Number(p.chf);
      const anHf = Number(p.ahf);
      const est = await estimateVbtSaltThermoWasm({
        saltFormula: p.salt,
        ions: [
          { formula: p.cf, charge: p.cc, count: p.cn, gasHfKj: p.chf.trim() && Number.isFinite(catHf) ? catHf : undefined },
          { formula: p.af, charge: p.ac, count: p.an, gasHfKj: p.ahf.trim() && Number.isFinite(anHf) ? anHf : undefined },
        ],
        tempK: 298.15,
      });
      setVbtResult(est);
    } finally {
      setVbtBusy(false);
    }
  };
  const [deltaHKj, setDeltaHKj] = useState(-45);
  const [deltaSJ, setDeltaSJ] = useState(-110);
  const [eaKj, setEaKj] = useState(75);
  const [thermoTempK, setThermoTempK] = useState(298);
  const thermoKin = useMemo(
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

  // T-x / P-x state
  const [presetId, setPresetId] = useState<string>(THERMO_SWEEP_PRESETS[0].id);
  const [pressureBar, setPressureBar] = useState<number>(1.0);
  const [cursorTempK, setCursorTempK] = useState<number>(THERMO_SWEEP_PRESETS[0].defaultTempK);
  const [canvasSweep, setCanvasSweep] = useState<InorganicSweepResult | null>(null);
  const [canvasLoading, setCanvasLoading] = useState(false);
  const [canvasMsg, setCanvasMsg] = useState<string | null>(null);

  // Pourbaix state
  const [pbElement, setPbElement] = useState<string>('Fe');
  const [pbConcExp, setPbConcExp] = useState<number>(-6);
  const [pbTempK, setPbTempK] = useState<number>(298.15);
  const [probePh, setProbePh] = useState<number>(7.0);
  const [probeE, setProbeE] = useState<number>(0.2);

  useEffect(() => {
    if (!showPhaseModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowPhaseModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPhaseModal, setShowPhaseModal]);

  const offlineSweep = useMemo(
    () => simulateOfflineThermoSweep(presetId, undefined, undefined, pressureBar, 35),
    [presetId, pressureBar]
  );

  const pourbaix = useMemo(
    () =>
      computePourbaixDiagram(pbElement, {
        ionConcM: Math.pow(10, pbConcExp),
        tempK: pbTempK,
        phSteps: 36,
        eSteps: 32,
      }),
    [pbElement, pbConcExp, pbTempK]
  );

  const probeInfo = useMemo(
    () => queryPourbaixPoint(pourbaix, probePh, probeE),
    [pourbaix, probePh, probeE]
  );

  if (!showPhaseModal) return null;

  const activePreset = offlineSweep.preset;
  const usingCanvasSweep = canvasSweep !== null && canvasSweep.points.length > 0;

  // Pick nearest point at cursorTempK
  const nearestOfflinePt = offlineSweep.points.reduce((best, pt) =>
    Math.abs(pt.tempK - cursorTempK) < Math.abs(best.tempK - cursorTempK) ? pt : best
  );

  const nearestCanvasPt = usingCanvasSweep
    ? canvasSweep.points.reduce((best, pt) =>
        Math.abs(pt.tempK - cursorTempK) < Math.abs(best.tempK - cursorTempK) ? pt : best
      )
    : null;

  const handleLoadCanvasInorganic = async () => {
    if (doc.nodes.length === 0) {
      setCanvasMsg('画布暂无节点，请先添加无机物质或使用左侧经典预设。');
      return;
    }
    setCanvasLoading(true);
    setCanvasMsg(null);
    try {
      const reactants = doc.nodes.slice(0, 5).map((n) => {
        const sum = computeSummary(n.graph);
        return {
          formula: formatDisplayFormulaSubscript(n.graph).replace(/[₀-₉]/g, (c) =>
            String('₀₁₂₃₄₅₆₇₈₉'.indexOf(c))
          ) || sum.formula,
          smiles: '',
          moles: 1.0,
          title: n.title,
        };
      });
      const res = await sweepInorganicEquilibrium({
        reactants,
        tMinK: 298.15,
        tMaxK: 1600,
        steps: 21,
        pressureBar,
        solvent: 'neat',
      });
      if (!res || res.points.length === 0) {
        setCanvasMsg('当前仅桌面端 NASA9 离线热力学库支持任意画布无机组合温度扫描。');
      } else {
        setCanvasSweep(res);
        setCursorTempK(res.transitionTempK ?? res.points[Math.floor(res.points.length / 2)].tempK);
        setCanvasMsg(res.summaryZh);
      }
    } finally {
      setCanvasLoading(false);
    }
  };

  const handleWriteSnapshotToCanvas = async () => {
    if (usingCanvasSweep && nearestCanvasPt) {
      for (const sp of nearestCanvasPt.species) {
        await importByNameOrSmiles(sp.displayFormula || sp.formula);
      }
      setCanvasMsg(`已将 ${nearestCanvasPt.tempK} K 平衡相态写入画布`);
      return;
    }
    const productsAtT = activePreset.species.filter(
      (s) => (nearestOfflinePt.speciesMoles[s.key] ?? 0) > 0.02
    );
    for (const sp of productsAtT) {
      await importByNameOrSmiles(sp.key);
    }
    setCanvasMsg(`已将 ${nearestOfflinePt.tempK} K 下主要共存物种写入画布`);
  };

  // Chart dimensions for T-x curve
  const W = 560;
  const H = 250;
  const PAD = { l: 48, r: 18, t: 18, b: 34 };
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;

  const tPoints = usingCanvasSweep ? canvasSweep.points : offlineSweep.points;
  const tMinChart = tPoints[0]?.tempK ?? 298;
  const tMaxChart = tPoints[tPoints.length - 1]?.tempK ?? 1500;
  const mapX = (t: number) =>
    PAD.l + ((t - tMinChart) / Math.max(1, tMaxChart - tMinChart)) * plotW;
  const mapY = (frac: number) => PAD.t + (1 - Math.max(0, Math.min(1, frac))) * plotH;

  // Pourbaix SVG dims
  const PW = 560;
  const PH = 300;
  const PPAD = { l: 50, r: 16, t: 16, b: 36 };
  const pW = PW - PPAD.l - PPAD.r;
  const pH = PH - PPAD.t - PPAD.b;
  const mapPbX = (ph: number) => PPAD.l + (ph / 14) * pW;
  const mapPbY = (e: number) =>
    PPAD.t + ((pourbaix.eMax - e) / (pourbaix.eMax - pourbaix.eMin)) * pH;

  return (
    <div
      data-modal-overlay="true"
      className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
      onClick={() => setShowPhaseModal(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Flame className="w-5 h-5 cb-text-warn shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                热力学与相图
              </h2>
              <p className="text-xs text-slate-400">
                NASA9 连续平衡相图、金属水相 Pourbaix 腐蚀边界及 ΔG°(T) / Arrhenius / Eyring 动力学计算
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('thermo')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  tab === 'thermo' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                T–x / P–x 连续平衡
              </button>
              <button
                type="button"
                onClick={() => setTab('pourbaix')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  tab === 'pourbaix' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Pourbaix (E–pH)
              </button>
              <button
                type="button"
                onClick={() => setTab('kinetics')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  tab === 'kinetics' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                热力学与动力学
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('vbt');
                  if (!vbtResult) void runVbtEstimate();
                }}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  tab === 'vbt' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                VBT 晶格热力学
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowPhaseModal(false)}
              className="cb-btn-secondary p-1.5 rounded-lg"
              aria-label="关闭热力学相图"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {tab === 'vbt' ? (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-sm font-semibold text-slate-100">
                    Jenkins–Glasser 体积热力学（VBT）晶格势能与固态熵计算器
                  </div>
                  <div className="text-slate-400 mt-0.5">
                    无需查表，由离子分子体积 Vm 与电荷实时估算库外新型多聚阳离子盐 / 弱配位阴离子盐的 U_POT、ΔH_L 与 S°(298 K)
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { label: 'S₁₉(AsF₆)₂', salt: 'S19(AsF6)2', cf: 'S19', cc: 2, cn: 1, chf: '1520', af: 'AsF6', ac: -1, an: 2, ahf: '-1750' },
                    { label: '[S₂₀][B₁₂Cl₁₂] (2025)', salt: 'S20B12Cl12', cf: 'S20', cc: 2, cn: 1, chf: '', af: 'B12Cl12', ac: -2, an: 1, ahf: '' },
                    { label: 'S₈(AsF₆)₂', salt: 'S8(AsF6)2', cf: 'S8', cc: 2, cn: 1, chf: '1690', af: 'AsF6', ac: -1, an: 2, ahf: '-1750' },
                    { label: 'S₄(AsF₆)₂', salt: 'S4(AsF6)2', cf: 'S4', cc: 2, cn: 1, chf: '1850', af: 'AsF6', ac: -1, an: 2, ahf: '-1750' },
                  ].map((pre) => (
                    <button
                      key={pre.label}
                      type="button"
                      onClick={() => {
                        setVbtSaltFormula(pre.salt);
                        setVbtCatFormula(pre.cf);
                        setVbtCatCharge(pre.cc);
                        setVbtCatCount(pre.cn);
                        setVbtCatGasHf(pre.chf);
                        setVbtAnFormula(pre.af);
                        setVbtAnCharge(pre.ac);
                        setVbtAnCount(pre.an);
                        setVbtAnGasHf(pre.ahf);
                        void runVbtEstimate(pre);
                      }}
                      className="px-2 py-1 rounded bg-slate-900 border border-slate-700 hover:cb-border-accent-soft text-slate-200 font-mono"
                    >
                      {pre.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-400">盐分子式</span>
                  <input value={vbtSaltFormula} onChange={(e) => setVbtSaltFormula(e.target.value)} className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">阳离子（式 / 电荷 / 计量 / 气相ΔfH°）</span>
                  <div className="grid grid-cols-4 gap-1">
                    <input value={vbtCatFormula} onChange={(e) => setVbtCatFormula(e.target.value)} className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono" />
                    <input type="number" value={vbtCatCharge} onChange={(e) => setVbtCatCharge(Number(e.target.value))} className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono" />
                    <input type="number" min={1} value={vbtCatCount} onChange={(e) => setVbtCatCount(Number(e.target.value))} className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono" />
                    <input placeholder="可选" value={vbtCatGasHf} onChange={(e) => setVbtCatGasHf(e.target.value)} className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono" />
                  </div>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">阴离子（式 / 电荷 / 计量 / 气相ΔfH°）</span>
                  <div className="grid grid-cols-4 gap-1">
                    <input value={vbtAnFormula} onChange={(e) => setVbtAnFormula(e.target.value)} className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono" />
                    <input type="number" value={vbtAnCharge} onChange={(e) => setVbtAnCharge(Number(e.target.value))} className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono" />
                    <input type="number" min={1} value={vbtAnCount} onChange={(e) => setVbtAnCount(Number(e.target.value))} className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono" />
                    <input placeholder="可选" value={vbtAnGasHf} onChange={(e) => setVbtAnGasHf(e.target.value)} className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono" />
                  </div>
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={vbtBusy}
                  onClick={() => void runVbtEstimate()}
                  className="cb-btn-primary px-3 py-1.5 rounded-md font-semibold"
                >
                  {vbtBusy ? 'WASM 计算中…' : '计算 VBT 晶格热力学'}
                </button>
              </div>

              {vbtResult && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800">
                  <div className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                    <div className="text-slate-400">公式单元体积 Vm</div>
                    <div className="text-base font-mono font-bold cb-text-accent mt-1">{vbtResult.formulaUnitVolumeNm3} nm³</div>
                  </div>
                  <div className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                    <div className="text-slate-400">晶格势能 U_POT</div>
                    <div className="text-base font-mono font-bold cb-text-warn mt-1">{vbtResult.uPotKj} kJ/mol</div>
                  </div>
                  <div className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                    <div className="text-slate-400">晶格焓 ΔH_L</div>
                    <div className="text-base font-mono font-bold text-slate-100 mt-1">{vbtResult.latticeEnthalpyKj} kJ/mol</div>
                  </div>
                  <div className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                    <div className="text-slate-400">固态标准熵 S°(298 K)</div>
                    <div className="text-base font-mono font-bold cb-text-success mt-1">{vbtResult.s298J} J/mol·K</div>
                  </div>
                  {vbtResult.hf298Kj !== null && (
                    <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 col-span-2">
                      <div className="text-slate-400">Born–Haber 固态生成焓 ΔfH°(s, 298 K)</div>
                      <div className="text-base font-mono font-bold text-slate-100 mt-1">{vbtResult.hf298Kj} kJ/mol</div>
                    </div>
                  )}
                  {vbtResult.gf298Kj !== null && (
                    <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 col-span-2">
                      <div className="text-slate-400">第三定律绝对自由能 G(298 K)（可直接注入 GEM）</div>
                      <div className="text-base font-mono font-bold cb-text-accent mt-1">{vbtResult.gf298Kj} kJ/mol</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : tab === 'kinetics' ? (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-4 text-xs">
              <div className="text-sm font-semibold text-slate-100">
                热力学平衡 ΔG°(T) 与 Arrhenius / Eyring 动力学计算器
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1">
                  <span className="flex justify-between text-slate-300">
                    <span>标准焓变 ΔH° (kJ/mol)</span>
                    <span className="font-mono cb-text-accent">{deltaHKj}</span>
                  </span>
                  <input type="range" min={-200} max={200} value={deltaHKj} onChange={(e) => setDeltaHKj(Number(e.target.value))} className="w-full" style={{ accentColor: 'var(--cb-accent)' }} />
                </label>
                <label className="space-y-1">
                  <span className="flex justify-between text-slate-300">
                    <span>标准熵变 ΔS° (J/mol·K)</span>
                    <span className="font-mono cb-text-accent">{deltaSJ}</span>
                  </span>
                  <input type="range" min={-300} max={300} value={deltaSJ} onChange={(e) => setDeltaSJ(Number(e.target.value))} className="w-full" style={{ accentColor: 'var(--cb-accent)' }} />
                </label>
                <label className="space-y-1">
                  <span className="flex justify-between text-slate-300">
                    <span>活化能 Eₐ (kJ/mol)</span>
                    <span className="font-mono cb-text-warn">{eaKj}</span>
                  </span>
                  <input type="range" min={15} max={180} value={eaKj} onChange={(e) => setEaKj(Number(e.target.value))} className="w-full" style={{ accentColor: 'var(--cb-sem-macro)' }} />
                </label>
                <label className="space-y-1">
                  <span className="flex justify-between text-slate-300">
                    <span>温度 T (K)</span>
                    <span className="font-mono cb-text-warn">{thermoTempK} K ({(thermoTempK - 273.15).toFixed(1)} °C)</span>
                  </span>
                  <input type="range" min={195} max={800} step={5} value={thermoTempK} onChange={(e) => setThermoTempK(Number(e.target.value))} className="w-full" style={{ accentColor: 'var(--cb-sem-macro)' }} />
                </label>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono">
                <div className="p-3 rounded bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 font-sans">ΔG°({thermoTempK} K)</div>
                  <div className="text-sm font-semibold mt-1" style={{ color: thermoKin.spontaneous ? 'var(--cb-sem-thermo)' : 'var(--cb-sem-danger)' }}>
                    {thermoKin.deltaGKj.toFixed(2)} kJ/mol
                  </div>
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">{thermoKin.spontaneous ? '热力学自发' : '热力学非自发'}</div>
                </div>
                <div className="p-3 rounded bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 font-sans">平衡常数 log₁₀(K_eq)</div>
                  <div className="text-sm font-semibold mt-1" style={{ color: 'var(--cb-accent)' }}>
                    {thermoKin.log10Keq.toFixed(2)}
                  </div>
                </div>
                <div className="p-3 rounded bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 font-sans">Arrhenius 速率 k(T)</div>
                  <div className="text-sm font-semibold mt-1" style={{ color: 'var(--cb-sem-macro)' }}>
                    {thermoKin.kArrhenius.toExponential(2)} s⁻¹
                  </div>
                </div>
                <div className="p-3 rounded bg-slate-900 border border-slate-800">
                  <div className="text-slate-400 font-sans">自发转变临界温度</div>
                  <div className="text-sm font-semibold mt-1 text-slate-100">
                    {thermoKin.crossoverTempK ? `${thermoKin.crossoverTempK.toFixed(1)} K` : '全温区同号'}
                  </div>
                </div>
              </div>
              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                注：精确酸碱滴定曲线与缓冲烧杯模拟器已统一归入「工具箱 → 称量与滴定」。
              </div>
            </div>
          ) : tab === 'thermo' ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* 左侧参数控制 */}
              <div className="space-y-3 bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1.5 font-medium">选择典型热力学体系</label>
                  <div className="space-y-1">
                    {THERMO_SWEEP_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setCanvasSweep(null);
                          setCanvasMsg(null);
                          setPresetId(p.id);
                          setCursorTempK(p.defaultTempK);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                          !usingCanvasSweep && presetId === p.id
                            ? 'cb-pill-accent font-semibold'
                            : 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <div>{p.titleZh}</div>
                        <div className="text-[calc(0.625rem*var(--cb-text-scale))] opacity-80 font-mono">
                          {p.equationZh}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <button
                    type="button"
                    disabled={canvasLoading}
                    onClick={() => void handleLoadCanvasInorganic()}
                    className="w-full cb-btn-secondary py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-1.5"
                  >
                    <Activity className="w-3.5 h-3.5 cb-text-accent" />
                    {canvasLoading ? '正在求解 NASA9 温度网格...' : '从当前画布物质运行 NASA9 温度扫描'}
                  </button>
                  {canvasMsg && (
                    <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 bg-slate-900 border border-slate-800 rounded-lg p-2">
                      {canvasMsg}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-2.5">
                  <div>
                    <div className="flex items-center justify-between text-slate-300 mb-1">
                      <span className="inline-flex items-center gap-1">
                        <Thermometer className="w-3.5 h-3.5 cb-text-warn" />
                        当前切片温度
                      </span>
                      <span className="font-mono font-semibold cb-text-warn">
                        {cursorTempK.toFixed(0)} K ({(cursorTempK - 273.15).toFixed(0)} °C)
                      </span>
                    </div>
                    <input
                      type="range"
                      min={tMinChart}
                      max={tMaxChart}
                      step={5}
                      value={Math.max(tMinChart, Math.min(tMaxChart, cursorTempK))}
                      onChange={(e) => setCursorTempK(Number(e.target.value))}
                      className="w-full cb-accent-warn"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-slate-300 mb-1">
                      <span className="inline-flex items-center gap-1">
                        <Gauge className="w-3.5 h-3.5 cb-text-accent" />
                        系统总压 P
                      </span>
                      <span className="font-mono font-semibold cb-text-accent">
                        {pressureBar < 1 ? pressureBar.toFixed(2) : pressureBar.toFixed(1)} bar
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={2.3}
                      step={0.05}
                      value={Math.log10(pressureBar)}
                      onChange={(e) => setPressureBar(Number(Math.pow(10, Number(e.target.value)).toPrecision(3)))}
                      className="w-full cb-accent-accent"
                    />
                    <div className="flex justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 font-mono">
                      <span>0.01 bar (真空)</span>
                      <span>1 bar</span>
                      <span>200 bar</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 右侧连续平衡曲线 + 实时组分 */}
              <div className="lg:col-span-2 space-y-3">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                  <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                    <div>
                      <div className="text-sm font-semibold text-slate-100">
                        {usingCanvasSweep ? '画布体系 NASA9 GEM 连续温度扫描' : activePreset.titleZh}
                      </div>
                      <div className="text-xs text-slate-400">
                        {usingCanvasSweep ? canvasSweep.summaryZh : activePreset.descriptionZh}
                      </div>
                    </div>
                    {(usingCanvasSweep ? canvasSweep.transitionTempK : offlineSweep.transitionTempK) !== null && (
                      <span className="cb-pill-accent px-2.5 py-1 rounded-md text-xs font-mono shrink-0">
                        平衡拐点 T* ≈ {(usingCanvasSweep ? canvasSweep.transitionTempK : offlineSweep.transitionTempK)?.toFixed(0)} K
                      </span>
                    )}
                  </div>

                  <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto bg-slate-900 rounded-lg border border-slate-800">
                    {[0, 0.25, 0.5, 0.75, 1.0].map((yVal) => {
                      const y = mapY(yVal);
                      return (
                        <g key={yVal}>
                          <line x1={PAD.l} y1={y} x2={W - PAD.r} y2={y} stroke="#334155" strokeDasharray="3 3" strokeWidth={1} />
                          <text x={PAD.l - 6} y={y + 3} textAnchor="end" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                            {Math.round(yVal * 100)}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Transition vertical marker */}
                    {(usingCanvasSweep ? canvasSweep.transitionTempK : offlineSweep.transitionTempK) !== null && (() => {
                      const tc = (usingCanvasSweep ? canvasSweep.transitionTempK : offlineSweep.transitionTempK)!;
                      const tx = mapX(tc);
                      return (
                        <g>
                          <line x1={tx} y1={PAD.t} x2={tx} y2={H - PAD.b} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1.5} />
                          <text x={tx + 4} y={PAD.t + 12} fill="#f59e0b" fontSize="10" fontFamily="monospace">
                            T*={tc.toFixed(0)}K
                          </text>
                        </g>
                      );
                    })()}

                    {/* Curves */}
                    {usingCanvasSweep
                      ? canvasSweep.speciesKeys.slice(0, 6).map((key, idx) => {
                          const d = canvasSweep.points
                            .map((pt, pIdx) => {
                              const tot = pt.species.reduce((s, sp) => s + sp.moles, 0) || 1;
                              const match = pt.species.find((sp) => (sp.displayFormula || sp.formula) === key);
                              const frac = (match?.moles ?? 0) / tot;
                              return `${pIdx === 0 ? 'M' : 'L'} ${mapX(pt.tempK).toFixed(1)} ${mapY(frac).toFixed(1)}`;
                            })
                            .join(' ');
                          return (
                            <path
                              key={key}
                              d={d}
                              fill="none"
                              stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                              strokeWidth={2.2}
                            />
                          );
                        })
                      : activePreset.species.map((sp, idx) => {
                          const d = offlineSweep.points
                            .map((pt, pIdx) => {
                              const frac = pt.speciesMoleFraction[sp.key] ?? 0;
                              return `${pIdx === 0 ? 'M' : 'L'} ${mapX(pt.tempK).toFixed(1)} ${mapY(frac).toFixed(1)}`;
                            })
                            .join(' ');
                          return (
                            <path
                              key={sp.key}
                              d={d}
                              fill="none"
                              stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                              strokeWidth={2.2}
                            />
                          );
                        })}

                    {/* Cursor line */}
                    <line
                      x1={mapX(cursorTempK)}
                      y1={PAD.t}
                      x2={mapX(cursorTempK)}
                      y2={H - PAD.b}
                      stroke="#38bdf8"
                      strokeWidth={1.5}
                    />
                    <text x={PAD.l + plotW / 2} y={H - 8} textAnchor="middle" fill="#94a3b8" fontSize="11">
                      温度 T (K) · {tMinChart.toFixed(0)} K → {tMaxChart.toFixed(0)} K
                    </text>
                  </svg>

                  {/* Legend */}
                  <div className="mt-2.5 flex flex-wrap gap-2 text-xs">
                    {(usingCanvasSweep ? canvasSweep.speciesKeys.slice(0, 6) : activePreset.species.map((s) => s.key)).map((key, idx) => {
                      const spMeta = !usingCanvasSweep ? activePreset.species[idx] : null;
                      return (
                        <span
                          key={key}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-200"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                          />
                          <span className="font-mono">{spMeta ? spMeta.formula : key}</span>
                          {spMeta && <span className="text-slate-400">{spMeta.nameZh}</span>}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {/* 当前温度切片读数与写入画布 */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3 flex-wrap">
                  {usingCanvasSweep && nearestCanvasPt ? (
                    <div className="space-y-1 text-xs">
                      <div className="font-semibold text-slate-100">
                        <CbDotText text={`T = ${nearestCanvasPt.tempK.toFixed(1)} K · ΔrG = ${nearestCanvasPt.deltaGKj >= 0 ? '+' : ''}${nearestCanvasPt.deltaGKj.toFixed(1)} kJ/mol · 气相 ${nearestCanvasPt.gasMoles} mol`} />
                      </div>
                      <div className="text-slate-300 font-mono">
                        {nearestCanvasPt.species
                          .map((s) => `${s.moles} ${s.displayFormula || s.formula} (${s.phase === 'gas' ? 'g' : 's'})`)
                          .join(' + ')}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1 text-xs">
                      <div className="font-semibold text-slate-100">
                        <CbDotText text={`T = ${nearestOfflinePt.tempK.toFixed(1)} K · 转化率 ${(nearestOfflinePt.extent * 100).toFixed(1)}% · ΔrG(T,P) = ${nearestOfflinePt.deltaGPressionAdjustedKj >= 0 ? '+' : ''}${nearestOfflinePt.deltaGPressionAdjustedKj.toFixed(1)} kJ/mol`} />
                      </div>
                      <div className="text-slate-300 font-mono">
                        <CbDotText text={activePreset.species
                          .map((s) => `${s.formula}: ${(nearestOfflinePt.speciesMoles[s.key] ?? 0).toFixed(2)} mol`)
                          .join(' · ')} />
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleWriteSnapshotToCanvas()}
                    className="cb-pill-accent px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    将该温度相态写入画布
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Pourbaix 参数栏 */}
              <div className="space-y-3 bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1.5 font-medium">选择金属元素体系</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {POURBAIX_ELEMENTS.map((el) => (
                      <button
                        key={el.id}
                        type="button"
                        onClick={() => setPbElement(el.id)}
                        className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                          pbElement === el.id
                            ? 'cb-pill-accent font-semibold'
                            : 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <div className="font-mono text-sm">{el.symbol}</div>
                        <div className="text-[calc(0.625rem*var(--cb-text-scale))] opacity-80 truncate">
                          {el.nameZh.replace(/\s*\(.*/, '')}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-2.5">
                  <div>
                    <div className="flex justify-between text-slate-300 mb-1">
                      <span>总溶出金属离子活度 [Mⁿ⁺]</span>
                      <span className="font-mono cb-text-accent">10^{pbConcExp} M</span>
                    </div>
                    <input
                      type="range"
                      min={-8}
                      max={0}
                      step={1}
                      value={pbConcExp}
                      onChange={(e) => setPbConcExp(Number(e.target.value))}
                      className="w-full cb-accent-accent"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-slate-300 mb-1">
                      <span>溶液温度 T</span>
                      <span className="font-mono cb-text-warn">{pbTempK.toFixed(0)} K</span>
                    </div>
                    <input
                      type="range"
                      min={273}
                      max={373}
                      step={5}
                      value={pbTempK}
                      onChange={(e) => setPbTempK(Number(e.target.value))}
                      className="w-full cb-accent-warn"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <div className="font-medium text-slate-300">点击右图或微调探测工况点：</div>
                  <div>
                    <div className="flex justify-between text-slate-400">
                      <span>pH</span>
                      <span className="font-mono text-slate-200">{probePh.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={14}
                      step={0.1}
                      value={probePh}
                      onChange={(e) => setProbePh(Number(e.target.value))}
                      className="w-full cb-accent-accent"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-400">
                      <span>电位 E (V vs SHE)</span>
                      <span className="font-mono text-slate-200">{probeE >= 0 ? '+' : ''}{probeE.toFixed(2)} V</span>
                    </div>
                    <input
                      type="range"
                      min={pourbaix.eMin}
                      max={pourbaix.eMax}
                      step={0.05}
                      value={probeE}
                      onChange={(e) => setProbeE(Number(e.target.value))}
                      className="w-full cb-accent-success"
                    />
                  </div>
                </div>
              </div>

              {/* 右侧 Pourbaix 网格渲染 + 探测结果 */}
              <div className="lg:col-span-2 space-y-3">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                  <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                    <div>
                      <div className="text-sm font-semibold text-slate-100">{pourbaix.element.nameZh}</div>
                      <div className="text-xs text-slate-400">{pourbaix.element.descriptionZh}</div>
                    </div>
                    <div className="flex items-center gap-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
                      <span className="cb-pill-success px-2 py-0.5 rounded">免疫</span>
                      <span className="cb-pill-accent px-2 py-0.5 rounded">钝化</span>
                      <span className="cb-pill-danger px-2 py-0.5 rounded">腐蚀</span>
                    </div>
                  </div>

                  <svg
                    viewBox={`0 0 ${PW} ${PH}`}
                    className="w-full h-auto bg-slate-900 rounded-lg border border-slate-800 cursor-crosshair"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const sx = ((e.clientX - rect.left) / rect.width) * PW;
                      const sy = ((e.clientY - rect.top) / rect.height) * PH;
                      const clickPh = Math.max(0, Math.min(14, ((sx - PPAD.l) / pW) * 14));
                      const clickE = Math.max(
                        pourbaix.eMin,
                        Math.min(pourbaix.eMax, pourbaix.eMax - ((sy - PPAD.t) / pH) * (pourbaix.eMax - pourbaix.eMin))
                      );
                      setProbePh(Math.round(clickPh * 10) / 10);
                      setProbeE(Math.round(clickE * 20) / 20);
                    }}
                  >
                    {/* Domain grid */}
                    {pourbaix.cells.map((cell, idx) => {
                      const pi = idx % pourbaix.phSteps;
                      const ei = Math.floor(idx / pourbaix.phSteps);
                      const cellW = pW / pourbaix.phSteps + 0.4;
                      const cellH = pH / pourbaix.eSteps + 0.4;
                      const x = PPAD.l + (pi / pourbaix.phSteps) * pW;
                      const y = PPAD.t + ((pourbaix.eSteps - 1 - ei) / pourbaix.eSteps) * pH;
                      return (
                        <rect
                          key={idx}
                          x={x}
                          y={y}
                          width={cellW}
                          height={cellH}
                          fill={DOMAIN_COLORS[cell.domain].fill}
                        />
                      );
                    })}

                    {/* Axes & ticks */}
                    {[0, 2, 4, 6, 7, 8, 10, 12, 14].map((phVal) => {
                      const x = mapPbX(phVal);
                      return (
                        <g key={phVal}>
                          <line x1={x} y1={PPAD.t} x2={x} y2={PH - PPAD.b} stroke="#475569" strokeOpacity={0.35} />
                          <text x={x} y={PH - PPAD.b + 14} textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                            {phVal}
                          </text>
                        </g>
                      );
                    })}
                    {[-1.5, -1.0, -0.5, 0, 0.5, 1.0, 1.5, 2.0].map((eVal) => {
                      const y = mapPbY(eVal);
                      return (
                        <g key={eVal}>
                          <line x1={PPAD.l} y1={y} x2={PW - PPAD.r} y2={y} stroke="#475569" strokeOpacity={0.35} />
                          <text x={PPAD.l - 6} y={y + 3} textAnchor="end" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                            {eVal.toFixed(1)}
                          </text>
                        </g>
                      );
                    })}

                    {/* Water stability dashed lines */}
                    <line
                      x1={mapPbX(0)}
                      y1={mapPbY(1.229)}
                      x2={mapPbX(14)}
                      y2={mapPbY(1.229 - 14 * pourbaix.waterSlopeVPerPh)}
                      stroke="#38bdf8"
                      strokeDasharray="5 3"
                      strokeWidth={1.6}
                    />
                    <line
                      x1={mapPbX(0)}
                      y1={mapPbY(0)}
                      x2={mapPbX(14)}
                      y2={mapPbY(-14 * pourbaix.waterSlopeVPerPh)}
                      stroke="#38bdf8"
                      strokeDasharray="5 3"
                      strokeWidth={1.6}
                    />

                    {/* Region labels */}
                    {pourbaix.regions
                      .filter((r) => r.cellCount >= 8)
                      .map((reg) => (
                        <text
                          key={reg.speciesId}
                          x={mapPbX(reg.centroidPh)}
                          y={mapPbY(reg.centroidE)}
                          textAnchor="middle"
                          fill="#f8fafc"
                          fontSize="11"
                          fontWeight="600"
                          fontFamily="monospace"
                        >
                          {reg.formula}
                        </text>
                      ))}

                    {/* Probe crosshair */}
                    <circle
                      cx={mapPbX(probePh)}
                      cy={mapPbY(probeE)}
                      r={5.5}
                      fill="#f59e0b"
                      stroke="#0f172a"
                      strokeWidth={1.8}
                    />

                    <text x={PPAD.l + pW / 2} y={PH - 6} textAnchor="middle" fill="#94a3b8" fontSize="11">
                      pH（点击相图任意位置实时读取热力学稳定态）
                    </text>
                    <text
                      x={13}
                      y={PPAD.t + pH / 2}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="10"
                      transform={`rotate(-90 13 ${PPAD.t + pH / 2})`}
                    >
                      E (V vs SHE)
                    </text>
                  </svg>
                </div>

                {/* Probe diagnostic card */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      {probeInfo.species.domain === 'corrosion' ? (
                        <ShieldAlert className="w-4 h-4 cb-text-danger" />
                      ) : probeInfo.species.domain === 'immunity' ? (
                        <ShieldCheck className="w-4 h-4 cb-text-success" />
                      ) : (
                        <Waves className="w-4 h-4 cb-text-accent" />
                      )}
                      <span className="font-semibold text-slate-100">
                        <CbDotText text={`pH ${probeInfo.ph.toFixed(1)} · E = ${probeInfo.eShe >= 0 ? '+' : ''}${probeInfo.eShe.toFixed(2)} V → 优势相：`} />
                        <span className="font-mono cb-text-warn ml-1">{probeInfo.species.formula}</span>
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-medium ${
                        probeInfo.species.domain === 'immunity'
                          ? 'cb-pill-success'
                          : probeInfo.species.domain === 'passivation'
                            ? 'cb-pill-accent'
                            : 'cb-pill-danger'
                      }`}
                    >
                      {DOMAIN_COLORS[probeInfo.species.domain].label}
                    </span>
                  </div>
                  <div className="text-slate-300"><CbDotText text={`${probeInfo.species.nameZh} · ${probeInfo.waterStatusZh}`} /></div>
                  <div className="text-slate-400">{probeInfo.adviceZh}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
