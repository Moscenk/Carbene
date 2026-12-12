import { resolveTheme } from '../theme/themes';
import React, { useCallback, useEffect, useRef } from 'react';
import * as $3Dmol from '3dmol';
import {
  Atom,
  Box,
  Cpu,
  Eye,
  EyeOff,
  Loader2,
  PanelRightClose,
  RotateCcw,
  Ruler,
} from 'lucide-react';
import {
  useWorkspaceStore,
  type RenderStyle3D,
  type SurfaceMode3D,
} from '../store/useWorkspaceStore';

const ESP_COLORS: Record<string, string> = {
  O: '#ef4444',
  N: '#3b82f6',
  F: '#f97316',
  Cl: '#22c55e',
  Br: '#a855f7',
  S: '#eab308',
  P: '#f59e0b',
  H: '#60a5fa',
  C: '#e2e8f0',
  Au: '#fbbf24',
};

interface HeavyBondMeasure {
  length: number;
  mid: { x: number; y: number; z: number };
}

/** 直接从 3D SDF 坐标计算每条重原子化学键的真实 3D 欧氏距离（Å），确保所见即所算 */
function extractHeavyBondMeasures(sdf: string): HeavyBondMeasure[] {
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 5) return [];
  const countsLine = lines[3];
  const nAtoms = parseInt(countsLine.slice(0, 3).trim(), 10);
  const nBonds = parseInt(countsLine.slice(3, 6).trim(), 10);
  if (!Number.isFinite(nAtoms) || !Number.isFinite(nBonds) || nAtoms <= 0) return [];

  const atoms: Array<{ x: number; y: number; z: number; elem: string }> = [];
  for (let i = 0; i < nAtoms; i++) {
    const line = lines[4 + i];
    if (!line) break;
    const x = parseFloat(line.slice(0, 10).trim());
    const y = parseFloat(line.slice(10, 20).trim());
    const z = parseFloat(line.slice(20, 30).trim());
    const elem = line.slice(31, 34).trim();
    atoms.push({ x, y, z, elem });
  }

  const out: HeavyBondMeasure[] = [];
  for (let i = 0; i < nBonds; i++) {
    const line = lines[4 + nAtoms + i];
    if (!line) break;
    const a1 = parseInt(line.slice(0, 3).trim(), 10) - 1;
    const a2 = parseInt(line.slice(3, 6).trim(), 10) - 1;
    const p1 = atoms[a1];
    const p2 = atoms[a2];
    if (!p1 || !p2) continue;
    if (p1.elem === 'H' || p2.elem === 'H') continue;
    const length = Math.hypot(p1.x - p2.x, p1.y - p2.y, p1.z - p2.z);
    out.push({
      length,
      mid: {
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2,
        z: (p1.z + p2.z) / 2,
      },
    });
  }
  return out;
}

export const Mol3DViewer: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<$3Dmol.GLViewer | null>(null);

  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const active3DSdf = useWorkspaceStore((s) => s.active3DSdf);
  const active3DSource = useWorkspaceStore((s) => s.active3DSource);
  const active3DError = useWorkspaceStore((s) => s.active3DError);
  const is3DLoading = useWorkspaceStore((s) => s.is3DLoading);
  const isXtbRunning = useWorkspaceStore((s) => s.isXtbRunning);
  const renderStyle = useWorkspaceStore((s) => s.renderStyle3D);
  const surfaceMode = useWorkspaceStore((s) => s.surfaceMode3D);
  const showHydrogens = useWorkspaceStore((s) => s.showHydrogens3D);
  const showBondLengths = useWorkspaceStore((s) => s.showBondLengths3D);

  const setRenderStyle = useWorkspaceStore((s) => s.setRenderStyle3D);
  const setSurfaceMode = useWorkspaceStore((s) => s.setSurfaceMode3D);
  const toggleHydrogens = useWorkspaceStore((s) => s.toggleHydrogens3D);
  const toggleBondLengths = useWorkspaceStore((s) => s.toggleBondLengths3D);
  const toggle3DDrawer = useWorkspaceStore((s) => s.toggle3DDrawer);
  const triggerXtbRefine = useWorkspaceStore((s) => s.triggerXtbRefine);
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const viewerBg = resolveTheme(themeId, customColors).viewer3dBg;

  const applyStyle = useCallback(
    (
      viewer: $3Dmol.GLViewer,
      style: RenderStyle3D,
      withH: boolean,
      surface: SurfaceMode3D,
      sdf: string,
      withBondLengths: boolean
    ) => {
      viewer.setStyle({}, {});
      viewer.removeAllSurfaces();
      viewer.removeAllLabels();
      const sel = withH ? {} : { elem: 'H', invert: true };

      if (style === 'ball-stick') {
        viewer.setStyle(sel, {
          stick: { radius: 0.14, colorscheme: 'Jmol' },
          sphere: { scale: 0.28, colorscheme: 'Jmol' },
        });
      } else if (style === 'sphere') {
        viewer.setStyle(sel, { sphere: { scale: 0.92, colorscheme: 'Jmol' } });
      } else {
        viewer.setStyle(sel, { stick: { radius: 0.18, colorscheme: 'Jmol' } });
      }

      if (surface === 'vdw') {
        viewer.addSurface($3Dmol.SurfaceType.VDW, { opacity: 0.65, color: '#cbd5e1' });
      } else if (surface === 'esp') {
        viewer.addSurface($3Dmol.SurfaceType.VDW, {
          opacity: 0.74,
          colorfunc: (atom: { elem?: string }) => ESP_COLORS[atom.elem || 'C'] || '#e2e8f0',
        } as unknown as Record<string, unknown>);
      }

      if (withBondLengths && sdf) {
        const measures = extractHeavyBondMeasures(sdf);
        for (const m of measures) {
          viewer.addLabel(`${m.length.toFixed(2)} Å`, {
            position: m.mid,
            fontSize: 11,
            fontColor: '#f8fafc',
            backgroundColor: '#0f172a',
            backgroundOpacity: 0.78,
            borderThickness: 0.5,
            borderColor: '#38bdf8',
            inFront: true,
          });
        }
      }

      viewer.render();
    },
    []
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const viewer = $3Dmol.createViewer(el, {
      backgroundColor: viewerBg,
      antialias: true,
    });
    viewerRef.current = viewer;

    const ro = new ResizeObserver(() => {
      viewerRef.current?.resize();
      viewerRef.current?.render();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      viewer.clear();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.setBackgroundColor(viewerBg, 1.0);
    viewer.render();
  }, [viewerBg]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.removeAllSurfaces();
    viewer.removeAllLabels();
    viewer.removeAllModels();
    if (!active3DSdf) {
      viewer.render();
      return;
    }
    viewer.addModel(active3DSdf, 'sdf');
    applyStyle(viewer, renderStyle, showHydrogens, surfaceMode, active3DSdf, showBondLengths);
    viewer.zoomTo();
    viewer.zoom(0.86);
    viewer.render();
  }, [active3DSdf, applyStyle, renderStyle, showHydrogens, surfaceMode, showBondLengths]);

  return (
    <aside className="w-80 xl:w-96 shrink-0 h-full bg-slate-900 border-l border-slate-800 flex flex-col overflow-hidden">
      <div className="h-10 px-3 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <Box className="w-3.5 h-3.5 text-sky-400" />
          <span className="text-xs font-semibold text-slate-100">3D 构象与物理精修</span>
          {active3DSource && (
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                active3DSource === 'GFN2-xTB'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-sky-500/15 text-sky-300'
              }`}
            >
              {active3DSource}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={toggle3DDrawer}
          className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
        >
          <PanelRightClose className="w-4 h-4" />
        </button>
      </div>

      {/* 样式与键长标注条 */}
      <div className="px-2.5 py-1.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-1.5 text-[11px] bg-slate-950/60 shrink-0">
        <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
          {(
            [
              { id: 'ball-stick', label: '球棍' },
              { id: 'sphere', label: '填充' },
              { id: 'stick', label: '棒状' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setRenderStyle(s.id)}
              className={`px-2 py-0.5 rounded ${
                renderStyle === s.id ? 'bg-sky-500 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
          {(
            [
              { id: 'none', label: '无面' },
              { id: 'vdw', label: 'VdW' },
              { id: 'esp', label: '极性' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSurfaceMode(m.id)}
              className={`px-1.5 py-0.5 rounded ${
                surfaceMode === m.id ? 'bg-sky-500 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleBondLengths}
            className={`p-1 rounded border transition-colors ${
              showBondLengths
                ? 'bg-sky-500 text-white border-sky-400'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-transparent'
            }`}
            title={showBondLengths ? '隐藏 3D 键长 (Å)' : '显示 3D 真实键长 (Å)'}
          >
            <Ruler className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleHydrogens}
            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            title={showHydrogens ? '隐藏氢原子' : '显示氢原子'}
          >
            {showHydrogens ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              viewerRef.current?.zoomTo();
              viewerRef.current?.zoom(0.86);
              viewerRef.current?.render();
            }}
            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            title="重置视角"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* L3 GFN2-xTB 一键精修按钮 */}
      <div className="px-2.5 py-2 border-b border-slate-800 bg-slate-950/40 shrink-0">
        <button
          type="button"
          disabled={isXtbRunning || !activeNodeId}
          onClick={() => void triggerXtbRefine()}
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 border border-emerald-500/40 text-xs text-emerald-300 font-medium transition-colors"
        >
          {isXtbRunning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Cpu className="w-3.5 h-3.5" />
          )}
          {isXtbRunning ? 'L3 GFN2-xTB 计算中…' : 'L3 GFN2-xTB 物理精修 + 福井热图'}
        </button>
      </div>

      <div className="relative flex-1 w-full h-full">
        <div ref={containerRef} className="w-full h-full" />
        {is3DLoading && (
          <div className="pointer-events-none absolute top-2.5 right-2.5 flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/90 border border-sky-500/40 text-[11px] text-sky-300">
            <Loader2 className="w-3 h-3 animate-spin" />
            MMFF94s 优化中…
          </div>
        )}
        {!active3DSdf && !is3DLoading && active3DError && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center text-slate-400 text-xs gap-2">
            <Atom className="w-8 h-8 opacity-50 text-amber-400" />
            <div className="font-medium text-slate-200">
              当前体系超出 MMFF94s 经典力场参数范围
            </div>
            <div className="text-[11px] text-slate-400 leading-relaxed">
              为保证 3D 构象真实性，不以 2D 平面坐标替代。请点击上方「L3 GFN2-xTB 物理精修」进行半经验量子化学优化。
            </div>
          </div>
        )}
        {!active3DSdf && !is3DLoading && !active3DError && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-500 text-xs">
            <Atom className="w-8 h-8 mb-2 opacity-50" />
            选中任意分子节点实时计算 3D 构象
          </div>
        )}
      </div>
    </aside>
  );
};
