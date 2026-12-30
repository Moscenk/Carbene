import React, { useEffect, useMemo, useState } from 'react';
import {
  Beaker,
  Calculator,
  Copy,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Plus,
  Scale,
  X,
} from 'lucide-react';
import { buildTitrationCanvasNetwork } from '../services/canvasToolBridge';
import { copyTextToClipboard, saveTextFile } from '../kernel/kernelBridge';
import {
  ACID_PRESETS,
  TITRATION_INDICATORS,
  buildAcidPresetFromGraph,
  computeTitrationSnapshot,
  simulateTitrationCurve,
} from '../kernel/physChemEngine';
import {
  buildRouteWeighingPlan,
  exportWeighingPlanCsv,
  exportWeighingPlanMarkdown,
  exportWeighingPlanPrintableHtml,
  type WeighingOverride,
} from '../kernel/stoichWorkbench';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export const LabWorkbenchModal: React.FC = () => {
  const showWorkbenchModal = useWorkspaceStore((s) => s.showWorkbenchModal);
  const setShowWorkbenchModal = useWorkspaceStore((s) => s.setShowWorkbenchModal);
  const workbenchInitialTab = useWorkspaceStore((s) => s.workbenchInitialTab);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const appendReactionNetworkToCanvas = useWorkspaceStore((s) => s.appendReactionNetworkToCanvas);

  const [tab, setTab] = useState<'stoich' | 'titration'>(workbenchInitialTab);

  // Tab 1: Weighing workbench
  const [scaleMode, setScaleMode] = useState<'product_mass_g' | 'limiting_mmol'>('product_mass_g');
  const [targetValue, setTargetValue] = useState<number>(5.0);
  const [overrides, setOverrides] = useState<Record<string, WeighingOverride>>({});
  const [exportHint, setExportHint] = useState<string | null>(null);

  // Tab 2: Titration beaker lab
  const [acidId, setAcidId] = useState<string>('h3po4');
  const [useCanvasMol, setUseCanvasMol] = useState<boolean>(false);
  const [acidConcM, setAcidConcM] = useState<number>(0.1);
  const [acidVolMl, setAcidVolMl] = useState<number>(25.0);
  const [baseConcM, setBaseConcM] = useState<number>(0.1);
  const [indicatorId, setIndicatorId] = useState<string>('phenolphthalein');
  const [vBaseMl, setVBaseMl] = useState<number>(0);

  useEffect(() => {
    if (showWorkbenchModal) {
      setTab(workbenchInitialTab);
    }
  }, [showWorkbenchModal, workbenchInitialTab]);

  useEffect(() => {
    if (!showWorkbenchModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowWorkbenchModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showWorkbenchModal, setShowWorkbenchModal]);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const weighingPlan = useMemo(
    () => buildRouteWeighingPlan(doc, { scaleMode, targetValue, overrides }),
    [doc, scaleMode, targetValue, overrides]
  );

  const canvasAcidPreset = useMemo(
    () => (activeNode ? buildAcidPresetFromGraph(activeNode.graph, activeNode.title) : null),
    [activeNode]
  );

  const activeAcidPreset =
    (useCanvasMol && canvasAcidPreset) ||
    ACID_PRESETS.find((a) => a.id === acidId) ||
    ACID_PRESETS[3];

  const titrationCurve = useMemo(
    () => simulateTitrationCurve(activeAcidPreset, acidConcM, acidVolMl, baseConcM),
    [activeAcidPreset, acidConcM, acidVolMl, baseConcM]
  );

  const maxVBase =
    titrationCurve.points[titrationCurve.points.length - 1]?.volumeMl ?? 60;

  const clampedVBase = Math.max(0, Math.min(maxVBase, vBaseMl));

  const snapshot = useMemo(
    () =>
      computeTitrationSnapshot(
        activeAcidPreset,
        clampedVBase,
        acidConcM,
        acidVolMl,
        baseConcM,
        indicatorId
      ),
    [activeAcidPreset, clampedVBase, acidConcM, acidVolMl, baseConcM, indicatorId]
  );

  if (!showWorkbenchModal) return null;

  const updateOverride = (key: string, patch: Partial<WeighingOverride>) => {
    setOverrides((prev) => ({
      ...prev,
      [key]: { ...(prev[key] ?? {}), ...patch },
    }));
  };

  // Titration dual chart dims
  const TW = 500;
  const TH = 225;
  const TP = { l: 42, r: 42, t: 16, b: 30 };
  const tPlotW = TW - TP.l - TP.r;
  const tPlotH = TH - TP.t - TP.b;
  const mapTX = (v: number) => TP.l + (v / Math.max(1e-3, maxVBase)) * tPlotW;
  const mapPhY = (ph: number) => TP.t + (1 - Math.max(0, Math.min(14, ph)) / 14) * tPlotH;

  // Compute derivative points along titrationCurve
  const derivPoints = titrationCurve.points.map((pt, idx) => {
    if (idx === 0 || idx === titrationCurve.points.length - 1) return { v: pt.volumeMl, dp: 0 };
    const prev = titrationCurve.points[idx - 1];
    const next = titrationCurve.points[idx + 1];
    const dp = Math.abs((next.pH - prev.pH) / Math.max(1e-4, next.volumeMl - prev.volumeMl));
    return { v: pt.volumeMl, dp: Math.min(25, dp) };
  });
  const maxDp = Math.max(2, ...derivPoints.map((d) => d.dp));
  const mapDpY = (dp: number) => TP.t + (1 - dp / maxDp) * tPlotH;

  const liquidLevelPct = Math.min(82, 26 + (clampedVBase / Math.max(1, maxVBase)) * 52);

  return (
    <div
      data-modal-overlay="true"
      className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
      onClick={() => setShowWorkbenchModal(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <Scale className="w-5 h-5 cb-text-success shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                称量与滴定
              </h2>
              <p className="text-xs text-slate-400">
                自动换算克重/体积/当量生成可打印实验投料单，以及联动指示剂变色与一阶导数突跃峰的滴定烧杯
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('stoich')}
                className={`px-3 py-1 rounded-md font-medium ${
                  tab === 'stoich' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                称量配料工作台 ({doc.edges.length} 步)
              </button>
              <button
                type="button"
                onClick={() => setTab('titration')}
                className={`px-3 py-1 rounded-md font-medium ${
                  tab === 'titration' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                滴定与缓冲烧杯实验室
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowWorkbenchModal(false)}
              className="cb-btn-secondary p-1.5 rounded-lg"
              aria-label="关闭实验工作台"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {tab === 'stoich' ? (
            <>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="inline-flex rounded-lg bg-slate-900 border border-slate-800 p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setScaleMode('product_mass_g');
                        setTargetValue(5.0);
                      }}
                      className={`px-2.5 py-1 rounded ${
                        scaleMode === 'product_mass_g' ? 'cb-pill-accent font-semibold' : 'text-slate-400'
                      }`}
                    >
                      按目标终产物克数 (g)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScaleMode('limiting_mmol');
                        setTargetValue(10.0);
                      }}
                      className={`px-2.5 py-1 rounded ${
                        scaleMode === 'limiting_mmol' ? 'cb-pill-accent font-semibold' : 'text-slate-400'
                      }`}
                    >
                      按起始限量底物 mmol
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400">
                      {scaleMode === 'product_mass_g' ? '目标产物质量 (g):' : '起始限量 (mmol):'}
                    </span>
                    <input
                      type="number"
                      min={0.01}
                      step={scaleMode === 'product_mass_g' ? 0.5 : 1}
                      value={targetValue}
                      onChange={(e) => setTargetValue(Math.max(0.001, Number(e.target.value) || 1))}
                      className="w-24 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <span className="cb-pill-success px-2 py-1 rounded font-mono">
                    总收率 {weighingPlan.overallYieldPct}% · AE {weighingPlan.atomEconomyPct}%
                  </span>
                  <button
                    type="button"
                    disabled={weighingPlan.steps.length === 0}
                    onClick={async () => {
                      await copyTextToClipboard(exportWeighingPlanMarkdown(weighingPlan));
                      setExportHint('已复制 Markdown 投料表到剪贴板');
                    }}
                    className="cb-btn-secondary px-2.5 py-1 rounded inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    复制 Markdown
                  </button>
                  <button
                    type="button"
                    disabled={weighingPlan.steps.length === 0}
                    onClick={async () => {
                      await saveTextFile(
                        'carbene_weighing_plan.csv',
                        '投料称量表 (.csv)',
                        ['csv'],
                        exportWeighingPlanCsv(weighingPlan)
                      );
                      setExportHint('已导出 carbene_weighing_plan.csv');
                    }}
                    className="cb-btn-secondary px-2.5 py-1 rounded inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    CSV
                  </button>
                  <button
                    type="button"
                    disabled={weighingPlan.steps.length === 0}
                    onClick={async () => {
                      await saveTextFile(
                        'carbene_weighing_sheet.html',
                        '可打印投料称量单 (.html)',
                        ['html'],
                        exportWeighingPlanPrintableHtml(weighingPlan)
                      );
                      setExportHint('已保存可打印 HTML 实验投料单');
                    }}
                    className="cb-pill-accent px-2.5 py-1 rounded inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" />
                    打印单 (HTML)
                  </button>
                </div>
              </div>

              {exportHint && (
                <div className="cb-pill-success px-3 py-1.5 rounded-lg">{exportHint}</div>
              )}

              {weighingPlan.steps.length === 0 ? (
                <div className="py-12 text-center bg-slate-950 border border-slate-800 rounded-xl text-slate-400 space-y-1.5">
                  <Calculator className="w-7 h-7 mx-auto text-slate-500" />
                  <div className="font-medium text-slate-200">当前画布暂无反应步骤</div>
                  <div>请先在画布连接反应物并生成一步或多步合成路线，再打开称量配料工作台自动算料。</div>
                </div>
              ) : (
                <div className="space-y-3">
                  {weighingPlan.steps.map((step) => (
                    <div
                      key={step.edgeId}
                      className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2.5 overflow-x-auto"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="font-semibold text-slate-100">
                          步骤 {step.stepNumber} · {step.conditions}
                        </div>
                        <div className="flex items-center gap-2 font-mono">
                          <span className="cb-pill-accent px-2 py-0.5 rounded">
                            基准限量 {step.limitingMmol.toFixed(2)} mmol
                          </span>
                          <span className="cb-pill-success px-2 py-0.5 rounded">
                            步骤收率 {step.yieldPct}%
                          </span>
                        </div>
                      </div>

                      <table className="w-full text-left border-collapse font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400 font-sans">
                            <th className="py-1.5 pr-2">角色</th>
                            <th className="py-1.5 pr-2">物质</th>
                            <th className="py-1.5 pr-2">分子式</th>
                            <th className="py-1.5 pr-2">MW</th>
                            <th className="py-1.5 pr-2">当量 (eq)</th>
                            <th className="py-1.5 pr-2">mmol</th>
                            <th className="py-1.5 pr-2">纯度 (%)</th>
                            <th className="py-1.5 pr-2">密度 (g/mL)</th>
                            <th className="py-1.5 pr-2">溶液浓度 (M)</th>
                            <th className="py-1.5 pr-2">称量质量</th>
                            <th className="py-1.5">体积 (mL)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...step.reactants, ...step.products].map((row) => (
                            <tr key={row.key} className="border-b border-slate-800/60">
                              <td className="py-1.5 pr-2 font-sans">
                                {row.role === 'reactant' ? (
                                  row.isLimiting ? (
                                    <span className="cb-pill-accent px-1.5 py-0.5 rounded">限量底物</span>
                                  ) : (
                                    <span className="text-slate-300">反应物</span>
                                  )
                                ) : (
                                  <span className="cb-pill-success px-1.5 py-0.5 rounded">产物</span>
                                )}
                              </td>
                              <td className="py-1.5 pr-2 font-sans text-slate-100">{row.title}</td>
                              <td className="py-1.5 pr-2 cb-text-accent">{row.formula}</td>
                              <td className="py-1.5 pr-2 text-slate-300">{row.mw.toFixed(2)}</td>
                              <td className="py-1.5 pr-2">
                                {row.role === 'reactant' && !row.isLimiting ? (
                                  <input
                                    type="number"
                                    min={0.1}
                                    step={0.1}
                                    value={row.equiv}
                                    onChange={(e) =>
                                      updateOverride(row.key, { equiv: Number(e.target.value) || 1 })
                                    }
                                    className="w-14 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-slate-100"
                                  />
                                ) : (
                                  row.equiv.toFixed(2)
                                )}
                              </td>
                              <td className="py-1.5 pr-2 cb-text-success">{row.mmol.toFixed(2)}</td>
                              <td className="py-1.5 pr-2">
                                <input
                                  type="number"
                                  min={1}
                                  max={100}
                                  value={row.purityPct}
                                  onChange={(e) =>
                                    updateOverride(row.key, { purityPct: Number(e.target.value) || 100 })
                                  }
                                  className="w-12 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-slate-100"
                                />
                              </td>
                              <td className="py-1.5 pr-2">
                                <input
                                  type="number"
                                  step={0.01}
                                  placeholder="—"
                                  value={row.densityGMl ?? ''}
                                  onChange={(e) =>
                                    updateOverride(row.key, {
                                      densityGMl: e.target.value ? Number(e.target.value) : undefined,
                                    })
                                  }
                                  className="w-14 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-slate-100"
                                />
                              </td>
                              <td className="py-1.5 pr-2">
                                <input
                                  type="number"
                                  step={0.1}
                                  placeholder="纯品"
                                  value={row.molarityM ?? ''}
                                  onChange={(e) =>
                                    updateOverride(row.key, {
                                      molarityM: e.target.value ? Number(e.target.value) : undefined,
                                    })
                                  }
                                  className="w-14 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-slate-100"
                                />
                              </td>
                              <td className="py-1.5 pr-2 text-slate-100 font-semibold">
                                {row.grossMassG >= 1
                                  ? `${row.grossMassG.toFixed(3)} g`
                                  : `${row.grossMassMg.toFixed(1)} mg`}
                              </td>
                              <td className="py-1.5 cb-text-warn">
                                {row.volumeMl !== null ? `${row.volumeMl.toFixed(2)} mL` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* 左侧：滴定参数 + 实时烧杯 SVG */}
              <div className="lg:col-span-5 space-y-3">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <FlaskConical className="w-4 h-4 cb-text-accent" />
                      待测酸碱与滴定剂设置
                    </span>
                    {canvasAcidPreset && (
                      <button
                        type="button"
                        onClick={() => setUseCanvasMol((v) => !v)}
                        className={`px-2 py-0.5 rounded ${
                          useCanvasMol ? 'cb-pill-accent font-semibold' : 'cb-btn-secondary'
                        }`}
                      >
                        {useCanvasMol ? '正使用画布分子' : `滴定「${activeNode?.title}」`}
                      </button>
                    )}
                  </div>

                  {!useCanvasMol && (
                    <div className="flex flex-wrap gap-1">
                      {ACID_PRESETS.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            setAcidId(a.id);
                            setVBaseMl(0);
                          }}
                          className={`px-2 py-1 rounded border ${
                            acidId === a.id
                              ? 'cb-pill-accent font-semibold'
                              : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {a.formula}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <label className="space-y-1 text-slate-400">
                      <span>被测酸 C (M)</span>
                      <input
                        type="number"
                        step={0.02}
                        min={0.01}
                        value={acidConcM}
                        onChange={(e) => setAcidConcM(Math.max(0.005, Number(e.target.value) || 0.1))}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                    <label className="space-y-1 text-slate-400">
                      <span>体积 V₀ (mL)</span>
                      <input
                        type="number"
                        step={5}
                        min={5}
                        value={acidVolMl}
                        onChange={(e) => setAcidVolMl(Math.max(1, Number(e.target.value) || 25))}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                    <label className="space-y-1 text-slate-400">
                      <span>NaOH C (M)</span>
                      <input
                        type="number"
                        step={0.02}
                        min={0.01}
                        value={baseConcM}
                        onChange={(e) => setBaseConcM(Math.max(0.005, Number(e.target.value) || 0.1))}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">酸碱指示剂选择</label>
                    <select
                      value={indicatorId}
                      onChange={(e) => setIndicatorId(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-100"
                    >
                      {TITRATION_INDICATORS.map((ind) => (
                        <option key={ind.id} value={ind.id}>
                          {ind.nameZh} — {ind.rangeText}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 可视化滴定管 + 烧杯变色指示器 */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200 inline-flex items-center gap-1.5">
                      <Beaker className="w-4 h-4 cb-text-success" />
                      实时烧杯显色与滴定管控制
                    </span>
                    <span className="cb-pill-accent px-2 py-0.5 rounded font-mono">
                      pH {snapshot.pH.toFixed(2)}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    <svg viewBox="0 0 150 180" className="w-36 h-44 shrink-0 bg-slate-900 rounded-lg border border-slate-800">
                      {/* Burette tip */}
                      <rect x="70" y="6" width="10" height="44" rx="2" fill="#1e293b" stroke="#64748b" strokeWidth="1.5" />
                      <rect x="72" y="10" width="6" height="32" fill="#38bdf8" opacity="0.55" />
                      <polygon points="72,50 78,50 75,64" fill="#94a3b8" />
                      {/* Falling droplet when dripping */}
                      {clampedVBase > 0 && (
                        <circle cx="75" cy="76" r="3" fill="#38bdf8" opacity="0.85" />
                      )}

                      {/* Erlenmeyer / Beaker */}
                      <path
                        d="M 42 86 L 42 162 Q 42 168 48 168 L 102 168 Q 108 168 108 162 L 108 86"
                        fill="none"
                        stroke="#94a3b8"
                        strokeWidth="2.5"
                      />
                      {/* Colored Indicator Solution */}
                      {(() => {
                        const topY = 166 - liquidLevelPct * 0.88;
                        return (
                          <path
                            d={`M 44 ${topY.toFixed(1)} L 106 ${topY.toFixed(1)} L 106 161 Q 106 166 101 166 L 49 166 Q 44 166 44 161 Z`}
                            fill={snapshot.indicatorHex}
                            fillOpacity={0.78}
                          />
                        );
                      })()}
                      <text x="75" y="156" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="700" fontFamily="monospace">
                        pH {snapshot.pH.toFixed(1)}
                      </text>
                    </svg>

                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="p-2 rounded bg-slate-900 border border-slate-800">
                        <div className="text-slate-400">当前溶液呈色</div>
                        <div className="flex items-center gap-2 mt-0.5 font-semibold text-slate-100">
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-slate-500 shrink-0"
                            style={{ backgroundColor: snapshot.indicatorHex }}
                          />
                          <span className="truncate">{snapshot.indicatorLabelZh}</span>
                        </div>
                      </div>
                      <div className="p-2 rounded bg-slate-900 border border-slate-800 font-mono">
                        <div className="text-slate-400 font-sans">一阶突跃斜率 · 缓冲容量</div>
                        <div className="cb-text-accent mt-0.5">
                          dpH/dV = {snapshot.dpHdV.toFixed(2)} · β = {snapshot.bufferCapacityBeta.toFixed(4)}
                        </div>
                      </div>
                      <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                        {snapshot.phaseNoteZh}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-slate-300">已滴加 NaOH 体积 V_base</span>
                      <span className="font-mono font-semibold cb-text-accent">
                        {clampedVBase.toFixed(2)} / {maxVBase.toFixed(1)} mL
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={maxVBase}
                      step={0.1}
                      value={clampedVBase}
                      onChange={(e) => setVBaseMl(Number(e.target.value))}
                      className="w-full cb-accent-accent"
                    />
                    <div className="flex flex-wrap gap-1.5 pt-1.5">
                      <button
                        type="button"
                        onClick={() => setVBaseMl(0)}
                        className="cb-btn-secondary px-2 py-0.5 rounded"
                      >
                        起点 0 mL
                      </button>
                      {titrationCurve.bufferZones.map((bz, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setVBaseMl(bz.volumeMl)}
                          className="cb-btn-secondary px-2 py-0.5 rounded"
                        >
                          半计量点 pKₐ{idx + 1}
                        </button>
                      ))}
                      {titrationCurve.equivalencePoints.map((ep, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setVBaseMl(ep.volumeMl)}
                          className="cb-pill-accent px-2 py-0.5 rounded"
                        >
                          {ep.label} ({ep.volumeMl.toFixed(1)} mL)
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          const net = buildTitrationCanvasNetwork(
                            activeAcidPreset.id,
                            activeAcidPreset.name,
                            activeAcidPreset.formula,
                            acidConcM,
                            acidVolMl,
                            baseConcM,
                            clampedVBase,
                            snapshot.pH
                          );
                          appendReactionNetworkToCanvas(
                            net.nodes,
                            net.edges,
                            `已将 ${activeAcidPreset.name} 滴定体系写入画布`
                          );
                          setShowWorkbenchModal(false);
                        }}
                        className="cb-btn-secondary px-2 py-0.5 rounded inline-flex items-center gap-1"
                        title="将当前酸碱滴定体系（酸 + NaOH ⇌ 水）写入无限画布"
                      >
                        <Plus className="w-3 h-3" />
                        写入滴定体系
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* 右侧：pH 曲线 + dpH/dV 一阶导数峰 + α 分布 */}
              <div className="lg:col-span-7 space-y-3">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="font-semibold text-slate-100">
                      {activeAcidPreset.name} · 电荷守恒精确滴定曲线与一阶导数 (dpH/dV)
                    </div>
                    <div className="flex items-center gap-3 text-[calc(0.6875rem*var(--cb-text-scale))]">
                      <span className="cb-text-accent">━ pH 曲线</span>
                      <span className="cb-text-warn">━ dpH/dV 突跃峰值</span>
                    </div>
                  </div>

                  <svg viewBox={`0 0 ${TW} ${TH}`} className="w-full h-auto bg-slate-900 rounded-lg border border-slate-800">
                    {[0, 2, 4, 7, 10, 12, 14].map((phVal) => {
                      const y = mapPhY(phVal);
                      return (
                        <g key={phVal}>
                          <line x1={TP.l} y1={y} x2={TW - TP.r} y2={y} stroke="#334155" strokeDasharray="3 3" strokeWidth={0.9} />
                          <text x={TP.l - 6} y={y + 3} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                            {phVal}
                          </text>
                        </g>
                      );
                    })}

                    {/* Derivative peak curve */}
                    <path
                      d={derivPoints
                        .map((d, i) => `${i === 0 ? 'M' : 'L'} ${mapTX(d.v).toFixed(1)} ${mapDpY(d.dp).toFixed(1)}`)
                        .join(' ')}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={1.6}
                      strokeOpacity={0.85}
                    />

                    {/* Main pH curve */}
                    <path
                      d={titrationCurve.points
                        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapTX(p.volumeMl).toFixed(1)} ${mapPhY(p.pH).toFixed(1)}`)
                        .join(' ')}
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth={2.3}
                    />

                    {/* Equivalence vertical markers */}
                    {titrationCurve.equivalencePoints.map((ep, idx) => (
                      <g key={idx}>
                        <line
                          x1={mapTX(ep.volumeMl)}
                          y1={TP.t}
                          x2={mapTX(ep.volumeMl)}
                          y2={TH - TP.b}
                          stroke="#10b981"
                          strokeDasharray="4 3"
                          strokeWidth={1.2}
                        />
                        <circle
                          cx={mapTX(ep.volumeMl)}
                          cy={mapPhY(ep.pH)}
                          r={3.5}
                          fill="#10b981"
                        />
                      </g>
                    ))}

                    {/* Current point */}
                    <circle
                      cx={mapTX(clampedVBase)}
                      cy={mapPhY(snapshot.pH)}
                      r={5.5}
                      fill={snapshot.indicatorHex}
                      stroke="#f8fafc"
                      strokeWidth={1.8}
                    />

                    <text x={TP.l + tPlotW / 2} y={TH - 6} textAnchor="middle" fill="#94a3b8" fontSize="10">
                      加入 NaOH 标准液积 V (mL)
                    </text>
                  </svg>
                </div>

                {/* α 微物种分数条 */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2">
                  <div className="font-semibold text-slate-200">
                    当前 pH {snapshot.pH.toFixed(2)} 下溶液微物种分布分数 (α₀ … αₙ)
                  </div>
                  <div className="h-5 rounded-lg overflow-hidden flex border border-slate-800">
                    {snapshot.alphaFractions.map((frac, idx) => {
                      const colors = ['#0284c7', '#10b981', '#f59e0b', '#a855f7'];
                      return frac > 0.005 ? (
                        <div
                          key={idx}
                          style={{
                            width: `${frac * 100}%`,
                            backgroundColor: colors[idx % colors.length],
                          }}
                          title={`α${idx} = ${(frac * 100).toFixed(1)}%`}
                        />
                      ) : null;
                    })}
                  </div>
                  <div className="flex flex-wrap gap-2 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                    {snapshot.alphaFractions.map((frac, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-200"
                      >
                        α{idx}: {(frac * 100).toFixed(1)}%
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
