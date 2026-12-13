import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { elementBySymbol } from '../kernel/localKernel';
import type { AtomNode, BondEdge, ChemGraph, ElectronSource, ElectronTarget } from '../kernel/types';
import { parseMolfileV2000 } from '../kernel/kernelBridge';
import { smilesTo2DMolfileWorker } from '../services/oclWorkerClient';
import { attachTemplateToAtom, fuseTemplateToBond, stampTemplateAtPoint } from './templateFusion';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  BOND_LEN,
  buildRingCoords,
  computeCurvedArrowPath,
  getBondMidpoint,
  snapTo30Deg,
} from './geometry';
import { MoleculeSvg } from './MoleculeSvg';

const HOTKEY_ELEMENTS: Record<string, string> = {
  c: 'C',
  n: 'N',
  o: 'O',
  p: 'P',
  s: 'S',
  f: 'F',
  h: 'H',
  b: 'B',
  l: 'Cl',
  r: 'Br',
  i: 'I',
  a: 'Au',
};

interface DragBondPreview {
  fromAtomId: number | null;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface DragArrowPreview {
  source: ElectronSource;
  start: [number, number];
  cursor: [number, number];
  electrons: 1 | 2;
}

/**
 * 单一共享 2D 分子编辑器与语义化弯箭头交互层（仅在双击/选中节点进入编辑态时激活）
 */
export const Editor2DCanvas: React.FC = () => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const activeTemplate = useWorkspaceStore((s) => s.activeTemplate);
  const setActiveTemplate = useWorkspaceStore((s) => s.setActiveTemplate);
  const templateGraphCacheRef = useRef<Map<string, ChemGraph>>(new Map());

  /** 解析模板 SMILES 为 2D 图（带缓存，避免每次点击都重算） */
  const resolveTemplateGraph = async (smiles: string): Promise<ChemGraph | null> => {
    const cached = templateGraphCacheRef.current.get(smiles);
    if (cached) return cached;
    try {
      const molfile = await smilesTo2DMolfileWorker(smiles);
      const [, g] = await parseMolfileV2000(molfile, 'tpl-stamp');
      templateGraphCacheRef.current.set(smiles, g);
      return g;
    } catch {
      return null;
    }
  };

  // Esc 退出模板贴附模式
  useEffect(() => {
    if (!activeTemplate) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setActiveTemplate(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTemplate, setActiveTemplate]);
  const activeElement = useWorkspaceStore((s) => s.activeElement);
  const draftArrows = useWorkspaceStore((s) => s.draftArrows);
  const showLonePairs = useWorkspaceStore((s) => s.showLonePairs);
  const heatmapMode = useWorkspaceStore((s) => s.heatmapMode);
  const showHbdHbaBadges = useWorkspaceStore((s) => s.showHbdHbaBadges);
  const showAtomIds = useWorkspaceStore((s) => s.showAtomIds);
  const showCipLabels = useWorkspaceStore((s) => s.showCipLabels);
  const activeOclAnalysis = useWorkspaceStore((s) => s.activeOclAnalysis);
  const highlightedAtomIds = useWorkspaceStore((s) => s.highlightedAtomIds);
  const mechanismError = useWorkspaceStore((s) => s.mechanismError);

  const closeNodeEditor = useWorkspaceStore((s) => s.closeNodeEditor);
  const cleanActive2DLayout = useWorkspaceStore((s) => s.cleanActive2DLayout);
  const commitActiveGraphEdit = useWorkspaceStore((s) => s.commitActiveGraphEdit);
  const cycleBondOrder = useWorkspaceStore((s) => s.cycleBondOrder);
  const setBondStereo = useWorkspaceStore((s) => s.setBondStereo);
  const setAtomElement = useWorkspaceStore((s) => s.setAtomElement);
  const adjustAtomCharge = useWorkspaceStore((s) => s.adjustAtomCharge);
  const deleteAtom = useWorkspaceStore((s) => s.deleteAtom);
  const deleteBond = useWorkspaceStore((s) => s.deleteBond);
  const addDraftArrow = useWorkspaceStore((s) => s.addDraftArrow);
  const removeLastDraftArrow = useWorkspaceStore((s) => s.removeLastDraftArrow);
  const clearDraftArrows = useWorkspaceStore((s) => s.clearDraftArrows);
  const submitDraftArrows = useWorkspaceStore((s) => s.submitDraftArrows);
  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
  const graph = activeNode?.graph ?? {
    id: 'empty',
    revision: 0,
    atoms: [],
    bonds: [],
    overlays: {
      partial_charges: [],
      charge_source: 'GasteigerL1' as const,
      fukui_nucleophilic: null,
      fukui_electrophilic: null,
      hbd_atoms: [],
      hba_atoms: [],
      diagnostics: [],
    },
  };

  const [hoveredAtomId, setHoveredAtomId] = useState<number | null>(null);
  const [hoveredBondId, setHoveredBondId] = useState<number | null>(null);
  const [dragBond, setDragBond] = useState<DragBondPreview | null>(null);
  const [dragArrow, setDragArrow] = useState<DragArrowPreview | null>(null);

  const clientToSvg = (e: React.PointerEvent): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const rect = svg.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (e.key === 'Enter' && draftArrows.length > 0) {
        e.preventDefault();
        void submitDraftArrows();
        return;
      }
      if (e.key === 'Escape') {
        if (draftArrows.length > 0) {
          e.preventDefault();
          clearDraftArrows();
        }
        return;
      }

      if (hoveredAtomId !== null) {
        const k = e.key.toLowerCase();
        if (HOTKEY_ELEMENTS[k]) {
          const meta = elementBySymbol(HOTKEY_ELEMENTS[k]);
          if (meta) {
            e.preventDefault();
            void setAtomElement(hoveredAtomId, meta.atomic_num);
          }
          return;
        }
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          void adjustAtomCharge(hoveredAtomId, 1);
          return;
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          void adjustAtomCharge(hoveredAtomId, -1);
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          void deleteAtom(hoveredAtomId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    hoveredAtomId,
    draftArrows.length,
    setAtomElement,
    adjustAtomCharge,
    deleteAtom,
    submitDraftArrows,
    clearDraftArrows,
    undo,
    redo,
  ]);

  const stampRingAt = async (cx: number, cy: number, sides: number, aromatic: boolean) => {
    const coords = buildRingCoords(cx, cy, sides, BOND_LEN);
    await commitActiveGraphEdit((draft) => {
      let nextAtomId = draft.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
      let nextBondId = draft.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;

      const ringAtomIds: number[] = [];
      for (const [rx, ry] of coords) {
        const nearby = draft.atoms.find((a) => Math.hypot(a.pos_2d[0] - rx, a.pos_2d[1] - ry) < 18);
        if (nearby) {
          ringAtomIds.push(nearby.id);
        } else {
          const id = nextAtomId++;
          draft.atoms.push({
            id,
            atomic_num: 6,
            formal_charge: 0,
            lone_pairs: 0,
            radical_electrons: 0,
            implicit_h: 0,
            pos_2d: [rx, ry],
            pos_3d: null,
          });
          ringAtomIds.push(id);
        }
      }

      for (let i = 0; i < sides; i++) {
        const u = ringAtomIds[i];
        const v = ringAtomIds[(i + 1) % sides];
        const exists = draft.bonds.some(
          (b) => (b.from === u && b.to === v) || (b.from === v && b.to === u)
        );
        if (!exists && u !== v) {
          draft.bonds.push({
            id: nextBondId++,
            from: u,
            to: v,
            order: aromatic && i % 2 === 0 ? 2 : 1,
            stereo: 'None',
          });
        }
      }
    }, aromatic ? '已拼接苯环（凯库勒构型）' : `已拼接 ${sides} 元环`);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const [x, y] = clientToSvg(e);
    // 模板贴附模式：空白处印章式放置整块模板
    if (activeTemplate) {
      void resolveTemplateGraph(activeTemplate.smiles).then((tplG) => {
        if (!tplG) return;
        void commitActiveGraphEdit((draft) => {
          stampTemplateAtPoint(draft, tplG, x, y);
        }, `已放置模板：${activeTemplate.nameZh}`);
      });
      return;
    }
    if (activeTool === 'benzene') return void stampRingAt(x, y, 6, true);
    if (activeTool === 'cyclohexane') return void stampRingAt(x, y, 6, false);
    if (activeTool === 'cyclopentane') return void stampRingAt(x, y, 5, false);
    if (activeTool === 'bond') {
      setDragBond({ fromAtomId: null, x0: x, y0: y, x1: x, y1: y });
    }
  };

  const handleAtomPointerDown = (atom: AtomNode, e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0) return;

    // 模板贴附模式：点击原子把模板挂载到该原子
    if (activeTemplate) {
      void resolveTemplateGraph(activeTemplate.smiles).then((tplG) => {
        if (!tplG) return;
        void commitActiveGraphEdit((draft) => {
          attachTemplateToAtom(draft, tplG, atom.id);
        }, `已将模板「${activeTemplate.nameZh}」贴附到原子 #${atom.id}`);
      });
      return;
    }

    if (activeTool === 'erase') return void deleteAtom(atom.id);
    if (activeTool === 'benzene') return void stampRingAt(atom.pos_2d[0] + BOND_LEN, atom.pos_2d[1], 6, true);
    if (activeTool === 'cyclohexane') return void stampRingAt(atom.pos_2d[0] + BOND_LEN, atom.pos_2d[1], 6, false);
    if (activeTool === 'cyclopentane') return void stampRingAt(atom.pos_2d[0] + BOND_LEN * 0.85, atom.pos_2d[1], 5, false);
    if (activeTool === 'arrow2' || activeTool === 'arrow1') {
      const electrons: 1 | 2 = activeTool === 'arrow2' ? 2 : 1;
      const source: ElectronSource =
        electrons === 1 && atom.radical_electrons > 0
          ? { Radical: atom.id }
          : { LonePair: atom.id };
      setDragArrow({ source, start: atom.pos_2d, cursor: atom.pos_2d, electrons });
      return;
    }
    if (activeTool === 'bond') {
      setDragBond({
        fromAtomId: atom.id,
        x0: atom.pos_2d[0],
        y0: atom.pos_2d[1],
        x1: atom.pos_2d[0],
        y1: atom.pos_2d[1],
      });
    }
  };

  const handleBondPointerDown = (bond: BondEdge, e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0) return;

    // 模板贴附模式：点击化学键并环融合
    if (activeTemplate) {
      void resolveTemplateGraph(activeTemplate.smiles).then((tplG) => {
        if (!tplG) return;
        void commitActiveGraphEdit((draft) => {
          fuseTemplateToBond(draft, tplG, bond.id);
        }, `已将模板「${activeTemplate.nameZh}」并环融合到化学键 #${bond.id}`);
      });
      return;
    }

    if (activeTool === 'erase') return void deleteBond(bond.id);
    if (activeTool === 'wedge') return void setBondStereo(bond.id, 'Wedge');
    if (activeTool === 'dash') return void setBondStereo(bond.id, 'Dash');
    if (activeTool === 'arrow2' || activeTool === 'arrow1') {
      const mid = getBondMidpoint(graph, bond);
      if (!mid) return;
      setDragArrow({
        source: { Bond: bond.id },
        start: mid,
        cursor: mid,
        electrons: activeTool === 'arrow2' ? 2 : 1,
      });
      return;
    }
    if (activeTool === 'bond') {
      void cycleBondOrder(bond.id);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const [x, y] = clientToSvg(e);
    if (dragBond) {
      const dist = Math.hypot(x - dragBond.x0, y - dragBond.y0);
      if (dist < 14) {
        setDragBond({ ...dragBond, x1: dragBond.x0, y1: dragBond.y0 });
      } else {
        const [sx, sy] = snapTo30Deg(dragBond.x0, dragBond.y0, x, y, BOND_LEN);
        setDragBond({ ...dragBond, x1: sx, y1: sy });
      }
    } else if (dragArrow) {
      setDragArrow({ ...dragArrow, cursor: [x, y] });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const [x, y] = clientToSvg(e);

    if (dragBond) {
      const moved = Math.hypot(dragBond.x1 - dragBond.x0, dragBond.y1 - dragBond.y0) > 10;
      const snapshot = dragBond;
      setDragBond(null);

      void commitActiveGraphEdit((draft) => {
        let nextAtomId = draft.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
        let nextBondId = draft.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;

        let startId = snapshot.fromAtomId;
        if (startId === null) {
          startId = nextAtomId++;
          draft.atoms.push({
            id: startId,
            atomic_num: activeElement,
            formal_charge: 0,
            lone_pairs: 0,
            radical_electrons: 0,
            implicit_h: 0,
            pos_2d: [snapshot.x0, snapshot.y0],
            pos_3d: null,
          });
        } else if (!moved) {
          const existing = draft.atoms.find((a) => a.id === startId);
          if (existing && existing.atomic_num !== activeElement) {
            existing.atomic_num = activeElement;
          }
          return;
        }
        if (!moved) return;

        const hitTarget = draft.atoms.find(
          (a) =>
            a.id !== startId &&
            Math.hypot(a.pos_2d[0] - snapshot.x1, a.pos_2d[1] - snapshot.y1) < 20
        );
        const endId = hitTarget ? hitTarget.id : nextAtomId++;
        if (!hitTarget) {
          draft.atoms.push({
            id: endId,
            atomic_num: activeElement,
            formal_charge: 0,
            lone_pairs: 0,
            radical_electrons: 0,
            implicit_h: 0,
            pos_2d: [snapshot.x1, snapshot.y1],
            pos_3d: null,
          });
        }

        const existingBond = draft.bonds.find(
          (b) => (b.from === startId && b.to === endId) || (b.from === endId && b.to === startId)
        );
        if (existingBond) {
          existingBond.order = Math.min(3, existingBond.order + 1);
        } else {
          draft.bonds.push({
            id: nextBondId++,
            from: startId,
            to: endId,
            order: 1,
            stereo: 'None',
          });
        }
      }, '已绘制化学键');
      return;
    }

    if (dragArrow) {
      const arrow = dragArrow;
      setDragArrow(null);

      const targetAtom = graph.atoms.find(
        (a) => Math.hypot(a.pos_2d[0] - x, a.pos_2d[1] - y) < 26
      );
      const targetBond = !targetAtom
        ? graph.bonds.find((b) => {
            const m = getBondMidpoint(graph, b);
            return m ? Math.hypot(m[0] - x, m[1] - y) < 24 : false;
          })
        : undefined;

      let target: ElectronTarget | null = null;
      if (targetAtom) {
        if ('LonePair' in arrow.source || 'Radical' in arrow.source) {
          const srcAtomId =
            'LonePair' in arrow.source ? arrow.source.LonePair : arrow.source.Radical;
          if (srcAtomId !== targetAtom.id) target = { NewBond: [srcAtomId, targetAtom.id] };
        } else if ('Bond' in arrow.source) {
          const srcBondId = arrow.source.Bond;
          const srcBond = graph.bonds.find((b) => b.id === srcBondId);
          if (srcBond) {
            if (srcBond.from === targetAtom.id || srcBond.to === targetAtom.id) {
              target = { Atom: targetAtom.id };
            } else {
              const a1 = graph.atoms.find((a) => a.id === srcBond.from);
              const a2 = graph.atoms.find((a) => a.id === srcBond.to);
              if (a1 && a2) {
                const d1 = Math.hypot(a1.pos_2d[0] - targetAtom.pos_2d[0], a1.pos_2d[1] - targetAtom.pos_2d[1]);
                const d2 = Math.hypot(a2.pos_2d[0] - targetAtom.pos_2d[0], a2.pos_2d[1] - targetAtom.pos_2d[1]);
                target = { NewBond: [d1 <= d2 ? a1.id : a2.id, targetAtom.id] };
              }
            }
          }
        }
      } else if (targetBond) {
        target = { NewBond: [targetBond.from, targetBond.to] };
      }

      if (target) {
        addDraftArrow({ electrons: arrow.electrons, source: arrow.source, target });
      }
    }
  };

  if (!activeNode) return null;

  return (
    <div className="relative flex-1 min-h-0 w-full h-full bg-[#0b1120] overflow-hidden flex flex-col">
      {/* 顶部返回无限画布面包屑 */}
      <div className="h-9 px-3 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={closeNodeEditor}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回无限合成画布
          </button>
          <span className="text-slate-400">正在编辑节点：</span>
          <span className="font-semibold text-sky-300">{activeNode.title}</span>
          <button
            type="button"
            onClick={() => void cleanActive2DLayout()}
            className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium"
            title="整理 2D 键长与键角（不影响热图与 3D 构象）"
          >
            <Sparkles className="w-3 h-3 text-sky-400" />
            整理 2D
          </button>
        </div>
        <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-500 hidden md:inline">
          画好弯箭头后按 Enter 自动生成产物
        </span>
      </div>

      <div className="relative flex-1 min-h-0 overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            backgroundImage: 'radial-gradient(#334155 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />

        <svg
          ref={svgRef}
          className="relative w-full h-full touch-none"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          <MoleculeSvg
            graph={graph}
            draftArrows={draftArrows}
            showLonePairs={showLonePairs}
            showGasteigerHeatmap={heatmapMode !== 'none'}
            heatmapMode={heatmapMode}
            showHbdHbaBadges={showHbdHbaBadges}
            showAtomIds={showAtomIds}
            showCipLabels={showCipLabels}
            cipAtoms={activeOclAnalysis?.cipAtoms}
            cipBonds={activeOclAnalysis?.cipBonds}
            highlightedAtomIds={highlightedAtomIds}
            hoveredAtomId={hoveredAtomId}
            hoveredBondId={hoveredBondId}
            interactive
            onAtomPointerDown={handleAtomPointerDown}
            onAtomPointerEnter={(a) => setHoveredAtomId(a.id)}
            onAtomPointerLeave={() => setHoveredAtomId(null)}
            onBondPointerDown={handleBondPointerDown}
            onBondPointerEnter={(b) => setHoveredBondId(b.id)}
            onBondPointerLeave={() => setHoveredBondId(null)}
          />

          {dragBond && Math.hypot(dragBond.x1 - dragBond.x0, dragBond.y1 - dragBond.y0) > 10 && (
            <line
              x1={dragBond.x0}
              y1={dragBond.y0}
              x2={dragBond.x1}
              y2={dragBond.y1}
              stroke="#38bdf8"
              strokeWidth={2.4}
              strokeDasharray="5 3"
              className="pointer-events-none"
            />
          )}

          {dragArrow && (() => {
            const { path, tipAngle, tipPoint } = computeCurvedArrowPath(
              dragArrow.start,
              dragArrow.cursor
            );
            const color = dragArrow.electrons === 2 ? '#f59e0b' : '#22d3ee';
            return (
              <g className="pointer-events-none" opacity={0.85}>
                <path d={path} fill="none" stroke={color} strokeWidth={2.2} strokeDasharray="5 3" />
                <g transform={`translate(${tipPoint[0]}, ${tipPoint[1]}) rotate(${(tipAngle * 180) / Math.PI})`}>
                  <polygon points="0,0 -10,-4 -7,0 -10,4" fill={color} />
                </g>
              </g>
            );
          })()}
        </svg>

        {(draftArrows.length > 0 || mechanismError) && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[92%]">
            {mechanismError && (
              <div className="px-3.5 py-1.5 rounded-lg bg-rose-950/90 border border-rose-500/50 text-xs text-rose-200 shadow-lg">
                {mechanismError}
              </div>
            )}
            {draftArrows.length > 0 && (
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900/95 border border-amber-500/40 shadow-2xl text-xs backdrop-blur-md">
                <span className="text-amber-300 font-medium">
                  弯箭头草稿态：{draftArrows.length} 根并发箭头
                </span>
                <button
                  type="button"
                  onClick={removeLastDraftArrow}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  <RotateCcw className="w-3 h-3" />
                  撤回
                </button>
                <button
                  type="button"
                  onClick={clearDraftArrows}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  <Trash2 className="w-3 h-3" />
                  清空
                </button>
                <button
                  type="button"
                  onClick={() => void submitDraftArrows()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  推演并生长产物节点 (Enter)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
