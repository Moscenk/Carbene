import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as $3Dmol from '3dmol';
import {
  Box,
  Download,
  FileUp,
  Layers,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { buildCrystalUnitNode } from '../services/canvasToolBridge';
import {
  CRYSTAL_PRESETS,
  XRD_SOURCES,
  buildCrystalSupercell,
  parseCifText,
  simulatePowderXrd,
  supercellToXyz,
} from '../kernel/crystalEngine';
import { saveTextFile } from '../kernel/kernelBridge';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

type CrystalRenderStyle = 'ballstick' | 'sphere' | 'polyhedra';

export const CrystalLabModal: React.FC = () => {
  const showCrystalModal = useWorkspaceStore((s) => s.showCrystalModal);
  const setShowCrystalModal = useWorkspaceStore((s) => s.setShowCrystalModal);
  const pendingCifImport = useWorkspaceStore((s) => s.pendingCifImport);
  const setPendingCifImport = useWorkspaceStore((s) => s.setPendingCifImport);
  const appendReactionNetworkToCanvas = useWorkspaceStore((s) => s.appendReactionNetworkToCanvas);

  const [presetId, setPresetId] = useState<string>(CRYSTAL_PRESETS[0].id);
  const [customCif, setCustomCif] = useState<{ name: string; text: string } | null>(null);
  const [supercellDim, setSupercellDim] = useState<[number, number, number]>([2, 2, 2]);
  const [renderStyle, setRenderStyle] = useState<CrystalRenderStyle>('polyhedra');
  const [xrdSourceId, setXrdSourceId] = useState<string>('CuKa');
  const [selectedPeakIdx, setSelectedPeakIdx] = useState<number>(0);

  const viewerDivRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<$3Dmol.GLViewer | null>(null);
  const cifInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (pendingCifImport) {
      setCustomCif({ name: pendingCifImport.name, text: pendingCifImport.content });
      setPendingCifImport(null);
    }
  }, [pendingCifImport, setPendingCifImport]);

  useEffect(() => {
    if (!showCrystalModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowCrystalModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCrystalModal, setShowCrystalModal]);

  const activePreset = CRYSTAL_PRESETS.find((p) => p.id === presetId) ?? CRYSTAL_PRESETS[0];

  const crystal = useMemo(
    () =>
      parseCifText(
        customCif ? customCif.text : activePreset.cifText,
        customCif ? customCif.name.replace(/\.cif$/i, '') : activePreset.titleZh
      ),
    [customCif, activePreset]
  );

  const supercell = useMemo(
    () => buildCrystalSupercell(crystal, supercellDim[0], supercellDim[1], supercellDim[2]),
    [crystal, supercellDim]
  );

  const xrdSource = XRD_SOURCES.find((s) => s.id === xrdSourceId) ?? XRD_SOURCES[0];
  const xrd = useMemo(
    () =>
      simulatePowderXrd(crystal, {
        wavelengthA: xrdSource.wavelengthA,
        sourceLabel: xrdSource.label,
      }),
    [crystal, xrdSource]
  );

  useEffect(() => {
    if (!showCrystalModal || !viewerDivRef.current) return;
    const host = viewerDivRef.current;
    host.innerHTML = '';
    const viewer = $3Dmol.createViewer(host, {
      backgroundColor: '#020617',
      antialias: true,
    });
    viewerRef.current = viewer;

    const xyz = supercellToXyz(supercell);
    viewer.addModel(xyz, 'xyz');

    if (renderStyle === 'sphere') {
      viewer.setStyle({}, { sphere: { scale: 0.72, colorscheme: 'Jmol' } });
    } else {
      viewer.setStyle(
        {},
        {
          sphere: { scale: renderStyle === 'polyhedra' ? 0.34 : 0.42, colorscheme: 'Jmol' },
          stick: { radius: 0.12, colorscheme: 'Jmol' },
        }
      );
      for (const b of supercell.bonds) {
        const p1 = supercell.atoms[b.from];
        const p2 = supercell.atoms[b.to];
        viewer.addCylinder({
          start: { x: p1.x, y: p1.y, z: p1.z },
          end: { x: p2.x, y: p2.y, z: p2.z },
          radius: 0.08,
          fromCap: 1,
          toCap: 1,
          color: '#94a3b8',
        });
      }
    }

    // Coordination polyhedra faces + edge highlights
    if (renderStyle === 'polyhedra' && supercell.polyhedra.length > 0) {
      for (const poly of supercell.polyhedra.slice(0, 24)) {
        const vertexArr = supercell.atoms.map((a) => ({ x: a.x, y: a.y, z: a.z }));
        const faceArr: number[] = [];
        for (const [i, j, k] of poly.faces) {
          faceArr.push(i, j, k);
        }
        try {
          viewer.addCustom({
            vertexArr: vertexArr as unknown as $3Dmol.XYZ[],
            normalArr: [],
            faceArr,
            color: poly.colorHex,
            alpha: 0.34,
          });
        } catch {
          // Safe fallback: wireframe edges on ligand hull
        }
        for (const [i, j, k] of poly.faces) {
          const pairs: Array<[number, number]> = [[i, j], [j, k], [k, i]];
          for (const [u, v] of pairs) {
            const au = supercell.atoms[u];
            const av = supercell.atoms[v];
            viewer.addLine({
              start: { x: au.x, y: au.y, z: au.z },
              end: { x: av.x, y: av.y, z: av.z },
              color: poly.colorHex,
            });
          }
        }
      }
    }

    // Primary unit cell wireframe + a/b/c crystallographic axes
    for (const edge of supercell.cellEdges) {
      viewer.addLine({
        start: { x: edge.start[0], y: edge.start[1], z: edge.start[2] },
        end: { x: edge.end[0], y: edge.end[1], z: edge.end[2] },
        color: '#cbd5e1',
        dashed: true,
      });
    }
    const { origin, aVec, bVec, cVec } = supercell.axes;
    const axisSpecs: Array<{ end: [number, number, number]; color: string }> = [
      { end: aVec, color: '#ef4444' },
      { end: bVec, color: '#22c55e' },
      { end: cVec, color: '#3b82f6' },
    ];
    for (const ax of axisSpecs) {
      viewer.addArrow({
        start: { x: origin[0], y: origin[1], z: origin[2] },
        end: { x: ax.end[0], y: ax.end[1], z: ax.end[2] },
        radius: 0.06,
        color: ax.color,
      });
    }

    viewer.zoomTo();
    viewer.render();

    return () => {
      try {
        viewer.clear();
      } catch {
        // ignore
      }
      viewerRef.current = null;
    };
  }, [showCrystalModal, supercell, renderStyle]);

  if (!showCrystalModal) return null;

  const topReflections = [...xrd.reflections]
    .sort((a, b) => b.relIntensity - a.relIntensity)
    .slice(0, 10);

  const selectedRef = xrd.reflections[Math.min(selectedPeakIdx, Math.max(0, xrd.reflections.length - 1))];

  const handleUploadCif = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCustomCif({ name: file.name, text });
    e.target.value = '';
  };

  const handleExportXrdCsv = async () => {
    const rows = ['two_theta_deg,d_spacing_A,hkl,relative_intensity_pct,multiplicity'];
    for (const r of xrd.reflections) {
      rows.push(`${r.twoTheta},${r.dSpacingA},${r.hklLabel},${r.relIntensity},${r.multiplicity}`);
    }
    await saveTextFile(
      `${crystal.name.replace(/[^\w-]+/g, '_')}_xrd.csv`,
      '粉末 XRD 衍射数据 (.csv)',
      ['csv'],
      rows.join('\n')
    );
  };

  // XRD SVG layout
  const XW = 560;
  const XH = 190;
  const XP = { l: 42, r: 16, t: 18, b: 30 };
  const xPlotW = XW - XP.l - XP.r;
  const xPlotH = XH - XP.t - XP.b;
  const mapXrdX = (tt: number) => XP.l + ((tt - 10) / 80) * xPlotW;
  const mapXrdY = (inten: number) => XP.t + (1 - Math.min(100, Math.max(0, inten)) / 105) * xPlotH;

  return (
    <div
      data-modal-overlay="true"
      className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
      onClick={() => setShowCrystalModal(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Box className="w-5 h-5 cb-text-accent shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                晶体与结构
              </h2>
              <p className="text-xs text-slate-400">
                支持拖入或导入标准晶体学 CIF 文件，自动构建周期性超胞、计算配位数/理论密度并模拟粉末 X 射线衍射图谱
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const node = buildCrystalUnitNode(
                  crystal.name,
                  crystal.formula,
                  crystal.spaceGroup,
                  crystal.densityGcm3
                );
                appendReactionNetworkToCanvas(
                  [node],
                  [],
                  `已将晶体 ${crystal.name} (${crystal.formula}) 写入画布`
                );
                setShowCrystalModal(false);
              }}
              className="cb-btn-secondary px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
              title="将当前晶胞化学式与空间群元数据作为卡片放入画布"
            >
              <Plus className="w-3.5 h-3.5" />
              写入画布
            </button>
            <button
              type="button"
              onClick={() => cifInputRef.current?.click()}
              className="cb-pill-accent px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
            >
              <FileUp className="w-3.5 h-3.5" />
              导入 .cif 文件
            </button>
            <input
              ref={cifInputRef}
              type="file"
              accept=".cif,.txt"
              className="hidden"
              onChange={(e) => void handleUploadCif(e)}
            />
            <button
              type="button"
              onClick={() => setShowCrystalModal(false)}
              className="cb-btn-secondary p-1.5 rounded-lg"
              aria-label="关闭晶体实验室"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 左侧：内置经典晶体库 + 晶胞参数 */}
          <div className="lg:col-span-4 space-y-3">
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-300">典型无机/材料晶体库 ({CRYSTAL_PRESETS.length})</span>
                {customCif && (
                  <button
                    type="button"
                    onClick={() => setCustomCif(null)}
                    className="cb-text-accent hover:underline"
                  >
                    切回内置库
                  </button>
                )}
              </div>
              <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                {CRYSTAL_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setCustomCif(null);
                      setPresetId(p.id);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                      !customCif && presetId === p.id
                        ? 'cb-pill-accent font-semibold'
                        : 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate">{p.titleZh}</span>
                      <span className="text-[calc(0.625rem*var(--cb-text-scale))] opacity-75 shrink-0">{p.categoryZh}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* 晶胞几何与密度卡 */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-100 truncate">{crystal.name}</span>
                <span className="cb-pill-ai px-2 py-0.5 rounded font-mono shrink-0">{crystal.spaceGroup}</span>
              </div>
              {!customCif && <div className="text-slate-400">{activePreset.descriptionZh}</div>}

              <div className="grid grid-cols-3 gap-1.5 pt-1 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                <div className="bg-slate-900 border border-slate-800 rounded p-1.5">
                  <div className="text-slate-400">a / Å</div>
                  <div className="text-slate-100">{crystal.a.toFixed(3)}</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded p-1.5">
                  <div className="text-slate-400">b / Å</div>
                  <div className="text-slate-100">{crystal.b.toFixed(3)}</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded p-1.5">
                  <div className="text-slate-400">c / Å</div>
                  <div className="text-slate-100">{crystal.c.toFixed(3)}</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded p-1.5">
                  <div className="text-slate-400">α / β / γ</div>
                  <div className="text-slate-100">{crystal.alpha}/{crystal.beta}/{crystal.gamma}°</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded p-1.5">
                  <div className="text-slate-400">晶胞体积</div>
                  <div className="text-slate-100">{crystal.volumeA3.toFixed(1)} Å³</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded p-1.5">
                  <div className="text-slate-400">理论密度</div>
                  <div className="cb-text-success font-semibold">{crystal.densityGcm3.toFixed(2)} g/cm³</div>
                </div>
              </div>

              {supercell.coordinationStats.length > 0 && (
                <div className="pt-2 border-t border-slate-800 space-y-1">
                  <div className="text-slate-400 font-medium">配位环境与平均键长：</div>
                  <div className="flex flex-wrap gap-1.5">
                    {supercell.coordinationStats.map((st) => (
                      <span
                        key={st.element}
                        className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-slate-200"
                      >
                        {st.element}: CN={st.cn} · d={st.meanDistA.toFixed(2)} Å
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 右侧：3D 晶胞视窗 + 粉末 XRD 图谱 */}
          <div className="lg:col-span-8 space-y-3">
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                <div className="flex items-center gap-1.5">
                  <Layers className="w-4 h-4 cb-text-accent" />
                  <span className="font-semibold text-slate-100">
                    3D 周期性晶胞（{supercell.na}×{supercell.nb}×{supercell.nc}，共 {supercell.atoms.length} 个原子 · {supercell.polyhedra.length} 个配位多面体）
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {([
                    [1, 1, 1],
                    [2, 2, 1],
                    [2, 2, 2],
                  ] as Array<[number, number, number]>).map((dim) => {
                    const active = supercellDim[0] === dim[0] && supercellDim[1] === dim[1] && supercellDim[2] === dim[2];
                    return (
                      <button
                        key={dim.join('x')}
                        type="button"
                        onClick={() => setSupercellDim(dim)}
                        className={`px-2 py-0.5 rounded font-mono ${active ? 'cb-pill-accent' : 'cb-btn-secondary'}`}
                      >
                        {dim.join('×')}
                      </button>
                    );
                  })}
                  <span className="text-slate-600">|</span>
                  {([
                    { id: 'polyhedra', label: '配位多面体' },
                    { id: 'ballstick', label: '球棍' },
                    { id: 'sphere', label: '密堆积球' },
                  ] as const).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setRenderStyle(st.id)}
                      className={`px-2 py-0.5 rounded ${renderStyle === st.id ? 'cb-pill-accent' : 'cb-btn-secondary'}`}
                    >
                      {st.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      viewerRef.current?.zoomTo();
                      viewerRef.current?.render();
                    }}
                    className="cb-btn-secondary p-1 rounded"
                    title="重置视角"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div
                ref={viewerDivRef}
                className="w-full h-64 rounded-lg overflow-hidden border border-slate-800 relative"
              />
              <div className="flex items-center justify-between text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                <span>晶轴图例：红 = a 轴 · 绿 = b 轴 · 蓝 = c 轴 · 虚线 = 原初单胞框</span>
                <span>左键旋转 · 滚轮缩放 · 右键平移</span>
              </div>
            </div>

            {/* 粉末 XRD 模拟 */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 cb-text-warn" />
                  <span className="font-semibold text-slate-100">粉末 X 射线衍射图谱 (Powder XRD)</span>
                  <span className="text-slate-400 font-mono">({xrd.reflections.length} 条允许衍射峰)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {XRD_SOURCES.map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setXrdSourceId(src.id)}
                      className={`px-2 py-0.5 rounded ${xrdSourceId === src.id ? 'cb-pill-accent' : 'cb-btn-secondary'}`}
                    >
                      {src.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => void handleExportXrdCsv()}
                    className="cb-btn-secondary px-2 py-0.5 rounded inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" />
                    CSV
                  </button>
                </div>
              </div>

              <svg viewBox={`0 0 ${XW} ${XH}`} className="w-full h-auto bg-slate-900 rounded-lg border border-slate-800">
                {[0, 25, 50, 75, 100].map((v) => {
                  const y = mapXrdY(v);
                  return (
                    <g key={v}>
                      <line x1={XP.l} y1={y} x2={XW - XP.r} y2={y} stroke="#334155" strokeDasharray="3 3" strokeWidth={0.9} />
                      <text x={XP.l - 5} y={y + 3} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                        {v}
                      </text>
                    </g>
                  );
                })}
                {[10, 20, 30, 40, 50, 60, 70, 80, 90].map((tt) => {
                  const x = mapXrdX(tt);
                  return (
                    <g key={tt}>
                      <line x1={x} y1={XP.t} x2={x} y2={XH - XP.b} stroke="#334155" strokeOpacity={0.35} />
                      <text x={x} y={XH - XP.b + 12} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                        {tt}°
                      </text>
                    </g>
                  );
                })}

                {/* Continuous pseudo-Voigt curve */}
                <path
                  d={xrd.curve
                    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapXrdX(pt.twoTheta).toFixed(1)} ${mapXrdY(pt.intensity).toFixed(1)}`)
                    .join(' ')}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={1.8}
                />

                {/* Top Miller index annotations */}
                {topReflections.slice(0, 6).map((ref) => {
                  const rx = mapXrdX(ref.twoTheta);
                  const ry = mapXrdY(ref.relIntensity);
                  return (
                    <g key={`${ref.hklLabel}-${ref.twoTheta}`}>
                      <line x1={rx} y1={ry} x2={rx} y2={ry - 6} stroke="#f59e0b" strokeWidth={1.2} />
                      <text x={rx} y={Math.max(XP.t + 9, ry - 9)} textAnchor="middle" fill="#fbbf24" fontSize="9" fontFamily="monospace">
                        {ref.hklLabel}
                      </text>
                    </g>
                  );
                })}

                {selectedRef && (
                  <circle
                    cx={mapXrdX(selectedRef.twoTheta)}
                    cy={mapXrdY(selectedRef.relIntensity)}
                    r={4}
                    fill="#f43f5e"
                    stroke="#0f172a"
                    strokeWidth={1.2}
                  />
                )}
                <text x={XP.l + xPlotW / 2} y={XH - 4} textAnchor="middle" fill="#94a3b8" fontSize="10">
                  2θ (degree)
                </text>
              </svg>

              {/* Top Reflections strip */}
              <div className="flex flex-wrap gap-1.5">
                {topReflections.map((ref, idx) => {
                  const fullIdx = xrd.reflections.indexOf(ref);
                  return (
                    <button
                      key={`${ref.hklLabel}-${idx}`}
                      type="button"
                      onClick={() => setSelectedPeakIdx(Math.max(0, fullIdx))}
                      className={`px-2 py-1 rounded border font-mono text-[calc(0.6875rem*var(--cb-text-scale))] ${
                        selectedPeakIdx === fullIdx
                          ? 'cb-pill-accent'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {ref.hklLabel} {ref.twoTheta.toFixed(2)}° · d={ref.dSpacingA.toFixed(2)}Å · {ref.relIntensity.toFixed(0)}%
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
