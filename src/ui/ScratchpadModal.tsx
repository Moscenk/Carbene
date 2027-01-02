import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Circle,
  Crop,
  Download,
  Eraser,
  FileText,
  FlaskConical,
  FolderOpen,
  GripHorizontal,
  ImagePlus,
  Minus,
  MousePointer2,
  PenTool,
  Pipette,
  Plus,
  Redo2,
  Spline,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { getAtomPos } from '../editor2d/geometry';
import { MoleculeSvg, computeViewBoxRenderScale } from '../editor2d/MoleculeSvg';
import { saveTextFile } from '../kernel/kernelBridge';
import { elementByNum } from '../kernel/localKernel';
import type {
  CanvasNode,
  CanvasScratchpad,
  CanvasScratchpadCard,
  CanvasScratchpadImage,
  CanvasScratchpadNote,
  ChemGraph,
} from '../kernel/types';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

type PadTool =
  | 'select'
  | 'pen'
  | 'line'
  | 'curve'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'eraser'
  | 'eyedropper';

interface Pt {
  x: number;
  y: number;
}

const BOARD_W = 1400;
const BOARD_H = 960;

const PEN_COLORS = [
  { label: '墨黑', value: '#1e293b' },
  { label: '群青', value: '#1d4ed8' },
  { label: '朱红', value: '#dc2626' },
  { label: '翠绿', value: '#15803d' },
  { label: '琥珀', value: '#d97706' },
  { label: '紫罗兰', value: '#7c3aed' },
  { label: '玫红', value: '#db2777' },
];

const EMPTY_SCRATCHPAD: CanvasScratchpad = {
  text: '',
  drawingDataUrl: undefined,
  images: [],
  cards: [],
  notes: [],
};

function computeGraphFormulaAndMw(graph: ChemGraph): { formula: string; mw: number } {
  const counts = new Map<string, number>();
  let mw = 0;
  for (const a of graph.atoms) {
    const el = elementByNum(a.atomic_num);
    const sym = el?.symbol ?? 'C';
    counts.set(sym, (counts.get(sym) ?? 0) + 1);
    mw += el?.atomic_weight ?? 12.011;
    const hCount = a.implicit_h ?? 0;
    if (hCount > 0) {
      counts.set('H', (counts.get('H') ?? 0) + hCount);
      mw += hCount * 1.008;
    }
  }
  const syms = [...counts.keys()].sort((a, b) => {
    if (a === 'C') return -1;
    if (b === 'C') return 1;
    if (a === 'H') return -1;
    if (b === 'H') return 1;
    return a.localeCompare(b);
  });
  const formula = syms
    .map((s) => {
      const n = counts.get(s) ?? 0;
      return n > 1 ? `${s}${n}` : s;
    })
    .join('');
  return { formula: formula || '—', mw: Math.round(mw * 100) / 100 };
}

function computeMoleculeViewBox(graph: ChemGraph): string {
  if (!graph.atoms || graph.atoms.length === 0) return '0 0 180 120';
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const a of graph.atoms) {
    const pt = getAtomPos(graph, a.id);
    if (!pt) continue;
    const [ax, ay] = pt;
    if (ax < minX) minX = ax;
    if (ay < minY) minY = ay;
    if (ax > maxX) maxX = ax;
    if (ay > maxY) maxY = ay;
  }
  if (!Number.isFinite(minX)) return '0 0 180 120';
  const pad = 34;
  const w = Math.max(80, maxX - minX + pad * 2);
  const h = Math.max(60, maxY - minY + pad * 2);
  return `${minX - pad} ${minY - pad} ${w} ${h}`;
}

function snapAnglePt(start: Pt, end: Pt, shiftKey: boolean): Pt {
  if (!shiftKey) return end;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return end;
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: start.x + Math.cos(angle) * len, y: start.y + Math.sin(angle) * len };
}

function drawArrowShape(ctx: CanvasRenderingContext2D, p0: Pt, p1: Pt, lineWidth: number) {
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.stroke();

  const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  const headLen = Math.max(10, lineWidth * 4.2);
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(
    p1.x - headLen * Math.cos(angle - Math.PI / 6),
    p1.y - headLen * Math.sin(angle - Math.PI / 6)
  );
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(
    p1.x - headLen * Math.cos(angle + Math.PI / 6),
    p1.y - headLen * Math.sin(angle + Math.PI / 6)
  );
  ctx.stroke();
  ctx.restore();
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  tool: PadTool,
  p0: Pt,
  p1: Pt,
  color: string,
  width: number,
  dashed: boolean,
  ctrl?: Pt
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dashed ? [Math.max(6, width * 2.5), Math.max(5, width * 2)] : []);
  if (tool === 'line') {
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  } else if (tool === 'arrow') {
    drawArrowShape(ctx, p0, p1, width);
  } else if (tool === 'curve') {
    const c = ctrl ?? { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(c.x, c.y, p1.x, p1.y);
    ctx.stroke();
  } else if (tool === 'rect') {
    ctx.strokeRect(
      Math.min(p0.x, p1.x),
      Math.min(p0.y, p1.y),
      Math.abs(p1.x - p0.x),
      Math.abs(p1.y - p0.y)
    );
  } else if (tool === 'ellipse') {
    const cx = (p0.x + p1.x) / 2;
    const cy = (p0.y + p1.y) / 2;
    const rx = Math.abs(p1.x - p0.x) / 2;
    const ry = Math.abs(p1.y - p0.y) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
      .join('')
  );
}

async function captureViewportRegionToPng(sel: {
  left: number;
  top: number;
  width: number;
  height: number;
}): Promise<string> {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(sel.width * dpr));
  out.height = Math.max(1, Math.round(sel.height * dpr));
  const ctx = out.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const bg =
    getComputedStyle(document.documentElement).getPropertyValue('--cb-bg').trim() || '#f8fafc';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, sel.width, sel.height);

  const intersects = (r: DOMRect) =>
    r.width > 0 &&
    r.height > 0 &&
    r.right > sel.left &&
    r.left < sel.left + sel.width &&
    r.bottom > sel.top &&
    r.top < sel.top + sel.height;

  const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>('canvas'));
  for (const cvs of canvases) {
    if (cvs.closest('[data-snip-overlay="true"]')) continue;
    const r = cvs.getBoundingClientRect();
    if (!intersects(r)) continue;
    try {
      ctx.drawImage(cvs, r.left - sel.left, r.top - sel.top, r.width, r.height);
    } catch {
      // ignore
    }
  }

  const cards = Array.from(
    document.querySelectorAll<HTMLElement>('[data-node-id], .cb-bauhaus-card')
  );
  for (const card of cards) {
    if (
      card.closest('[data-snip-overlay="true"]') ||
      card.closest('[data-scratchpad-dropzone="true"]')
    ) {
      continue;
    }
    const r = card.getBoundingClientRect();
    if (!intersects(r)) continue;
    const cs = getComputedStyle(card);
    ctx.save();
    ctx.fillStyle =
      cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)'
        ? cs.backgroundColor
        : '#ffffff';
    ctx.strokeStyle = cs.borderColor || '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.fillRect(r.left - sel.left, r.top - sel.top, r.width, r.height);
    ctx.strokeRect(r.left - sel.left, r.top - sel.top, r.width, r.height);
    ctx.restore();
  }

  const svgs = Array.from(document.querySelectorAll<SVGSVGElement>('svg'));
  const serializer = new XMLSerializer();
  for (const svg of svgs) {
    if (
      svg.closest('[data-snip-overlay="true"]') ||
      svg.closest('[data-scratchpad-dropzone="true"]')
    ) {
      continue;
    }
    const r = svg.getBoundingClientRect();
    if (!intersects(r)) continue;
    if (r.width < 12 && r.height < 12) continue;
    try {
      const clone = svg.cloneNode(true) as SVGSVGElement;
      if (!clone.getAttribute('xmlns')) {
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }
      clone.setAttribute('width', String(r.width));
      clone.setAttribute('height', String(r.height));
      const xml = serializer.serializeToString(clone);
      const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            ctx.drawImage(img, r.left - sel.left, r.top - sel.top, r.width, r.height);
          } catch {
            // ignore
          }
          resolve();
        };
        img.onerror = () => resolve();
        img.src = url;
      });
    } catch {
      // ignore
    }
  }

  const textEls = Array.from(
    document.querySelectorAll<HTMLElement>(
      'main [data-node-id] span, main [data-node-id] div, main [data-edge-id] span'
    )
  );
  for (const el of textEls) {
    if (el.children.length > 0) continue;
    const txt = (el.textContent ?? '').trim();
    if (!txt || txt.length > 60) continue;
    const r = el.getBoundingClientRect();
    if (!intersects(r) || r.width < 4 || r.height < 6) continue;
    const cs = getComputedStyle(el);
    ctx.save();
    ctx.font = `${cs.fontWeight || '400'} ${cs.fontSize || '12px'} ${cs.fontFamily || 'system-ui, sans-serif'}`;
    ctx.fillStyle = cs.color || '#1e293b';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, r.left - sel.left, r.top - sel.top + r.height / 2, r.width + 6);
    ctx.restore();
  }

  return out.toDataURL('image/png');
}

export const ScratchpadModal: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const showScratchpad = useWorkspaceStore((s) => s.showScratchpad);
  const setShowScratchpad = useWorkspaceStore((s) => s.setShowScratchpad);
  const docId = useWorkspaceStore((s) => s.doc.id);
  const docTitle = useWorkspaceStore((s) => s.doc.title);
  const docNodes = useWorkspaceStore((s) => s.doc.nodes);
  const scratchpad = useWorkspaceStore((s) => s.doc.scratchpad) ?? EMPTY_SCRATCHPAD;
  const updateDocScratchpad = useWorkspaceStore((s) => s.updateDocScratchpad);
  const favoriteCurrentScratchpad = useWorkspaceStore((s) => s.favoriteCurrentScratchpad);
  const selectNode = useWorkspaceStore((s) => s.selectNode);
  const duplicateNodes = useWorkspaceStore((s) => s.duplicateNodes);

  const cards = scratchpad.cards ?? [];
  const notes = scratchpad.notes ?? [];
  const images = scratchpad.images ?? [];

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 720, h: 560 });

  // 统一草稿页工具状态
  const [tool, setTool] = useState<PadTool>('pen');
  const [penColor, setPenColor] = useState<string>('#1e293b');
  const [penSize, setPenSize] = useState<number>(3);
  const [dashed, setDashed] = useState<boolean>(false);
  const [curvePending, setCurvePending] = useState<{ p0: Pt; p1: Pt } | null>(null);
  const [historyLen, setHistoryLen] = useState<{ undo: number; redo: number }>({ undo: 0, redo: 0 });
  const [showNodePicker, setShowNodePicker] = useState<boolean>(false);
  const [showCanvasDir, setShowCanvasDir] = useState<boolean>(!embedded);

  // 拖拽接收主画布物质卡片
  const [dropHover, setDropHover] = useState<{ active: boolean; count: number }>({
    active: false,
    count: 0,
  });

  // 框选截图
  const [isSnipping, setIsSnipping] = useState<boolean>(false);
  const [snipBox, setSnipBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null
  );
  const snipDragRef = useRef<{ x0: number; y0: number } | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);

  // 窗口拖动/缩放
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const resizeRef = useRef<{
    edge: 'r' | 'b' | 'rb';
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // 页内对象拖动/缩放
  const itemActionRef = useRef<{
    kind: 'note' | 'card' | 'image';
    mode: 'move' | 'resize';
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<boolean>(false);
  const startPtRef = useRef<Pt | null>(null);
  const lastPtRef = useRef<Pt | null>(null);
  const undoStackRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 打开时居中定位
  useEffect(() => {
    if (!showScratchpad) return;
    if (pos === null) {
      const w = Math.min(720, window.innerWidth - 32);
      const h = Math.min(560, window.innerHeight - 96);
      setPos({
        x: Math.max(16, Math.round((window.innerWidth - w) / 2)),
        y: Math.max(56, Math.round((window.innerHeight - h) / 2)),
      });
    }
  }, [showScratchpad, pos]);

  // 兼容旧版纯文本 scratchpad.text：首次打开若仅有 text 没有 notes 块，自动迁为首个文字块
  useEffect(() => {
    if (!showScratchpad) return;
    if (scratchpad.text.trim() && (!scratchpad.notes || scratchpad.notes.length === 0)) {
      updateDocScratchpad({
        notes: [
          {
            id: `note-migrated-${Date.now()}`,
            text: scratchpad.text,
            x: 24,
            y: 24,
            w: 280,
            h: 150,
            createdAt: new Date().toISOString(),
          },
        ],
      });
    }
  }, [showScratchpad, scratchpad.text, scratchpad.notes, updateDocScratchpad]);

  const syncMergedText = useCallback(
    (nextNotes: CanvasScratchpadNote[]) => {
      const merged = nextNotes
        .map((n) => n.text.trim())
        .filter(Boolean)
        .join('\n\n');
      updateDocScratchpad({ notes: nextNotes, text: merged });
    },
    [updateDocScratchpad]
  );

  const buildCardFromNode = useCallback((node: CanvasNode, indexOffset = 0): CanvasScratchpadCard => {
    const clonedGraph: ChemGraph = JSON.parse(JSON.stringify(node.graph));
    const { formula, mw } = computeGraphFormulaAndMw(clonedGraph);
    const sc = boardScrollRef.current;
    const baseX = (sc?.scrollLeft ?? 0) + 32 + indexOffset * 28;
    const baseY = (sc?.scrollTop ?? 0) + 32 + indexOffset * 28;
    return {
      id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceNodeId: node.id,
      title: node.title || '未命名物质',
      formula,
      molecularWeight: mw,
      note: node.notes || '',
      graph: clonedGraph,
      x: baseX,
      y: baseY,
      w: 210,
      createdAt: new Date().toISOString(),
    };
  }, []);

  // 监听从主画布拖动物质卡片悬停 / 松手复制到草稿页
  useEffect(() => {
    if (!showScratchpad) return;
    const onHover = (ev: Event) => {
      const detail = (ev as CustomEvent<{ active: boolean; count: number }>).detail;
      setDropHover(detail ?? { active: false, count: 0 });
    };
    const onDropNodes = (ev: Event) => {
      const detail = (ev as CustomEvent<{ nodeIds: string[] }>).detail;
      const ids = detail?.nodeIds ?? [];
      if (ids.length === 0) return;
      const state = useWorkspaceStore.getState();
      const matched = ids
        .map((id) => state.doc.nodes.find((n) => n.id === id))
        .filter((n): n is CanvasNode => Boolean(n));
      if (matched.length === 0) return;
      const cur = state.doc.scratchpad ?? EMPTY_SCRATCHPAD;
      const newCards = matched.map((n, idx) => buildCardFromNode(n, idx));
      updateDocScratchpad({ cards: [...(cur.cards ?? []), ...newCards] });
      setTool('select');
      setDropHover({ active: false, count: 0 });
      setFeedback(
        matched.length === 1
          ? `已复制物质卡片「${matched[0].title}」到草稿页`
          : `已复制 ${matched.length} 张物质卡片到草稿页`
      );
    };
    window.addEventListener('carbene-scratchpad-drag-hover', onHover);
    window.addEventListener('carbene-scratchpad-drop-nodes', onDropNodes);
    return () => {
      window.removeEventListener('carbene-scratchpad-drag-hover', onHover);
      window.removeEventListener('carbene-scratchpad-drop-nodes', onDropNodes);
    };
  }, [showScratchpad, buildCardFromNode, updateDocScratchpad]);

  // 同步底层绘图到 canvas
  useEffect(() => {
    if (!showScratchpad || isSnipping) return;
    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cvs.width, cvs.height);
    if (scratchpad.drawingDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, cvs.width, cvs.height);
      };
      img.src = scratchpad.drawingDataUrl;
    }
  }, [showScratchpad, docId, scratchpad.drawingDataUrl, isSnipping]);

  // Esc 取消曲线 / 框选截图
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isSnipping) {
          setIsSnipping(false);
          setSnipBox(null);
          snipDragRef.current = null;
        }
        if (curvePending) {
          setCurvePending(null);
          const pCtx = previewCanvasRef.current?.getContext('2d');
          if (pCtx) pCtx.clearRect(0, 0, BOARD_W, BOARD_H);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSnipping, curvePending]);

  // Ctrl+V 粘贴截图直接落到同一草稿页
  useEffect(() => {
    if (!showScratchpad) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result !== 'string') return;
            const sc = boardScrollRef.current;
            const cur = useWorkspaceStore.getState().doc.scratchpad ?? EMPTY_SCRATCHPAD;
            const nextImg: CanvasScratchpadImage = {
              id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: `粘贴截图 ${new Date().toLocaleTimeString()}`,
              dataUrl: reader.result,
              x: (sc?.scrollLeft ?? 0) + 40 + (cur.images.length % 5) * 24,
              y: (sc?.scrollTop ?? 0) + 40 + (cur.images.length % 5) * 24,
              w: 280,
              h: 200,
              createdAt: new Date().toISOString(),
            };
            updateDocScratchpad({ images: [...cur.images, nextImg] });
            setTool('select');
            setFeedback('已粘贴截图到草稿页');
          };
          reader.readAsDataURL(blob);
          e.preventDefault();
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [showScratchpad, updateDocScratchpad]);

  // 窗口拖拽/缩放 + 页内元素拖拽/缩放
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ia = itemActionRef.current;
      if (ia) {
        const dx = e.clientX - ia.startX;
        const dy = e.clientY - ia.startY;
        const cur = useWorkspaceStore.getState().doc.scratchpad ?? EMPTY_SCRATCHPAD;
        if (ia.kind === 'note') {
          const next = (cur.notes ?? []).map((n) =>
            n.id === ia.id
              ? ia.mode === 'move'
                ? { ...n, x: Math.max(0, Math.round(ia.origX + dx)), y: Math.max(0, Math.round(ia.origY + dy)) }
                : { ...n, w: Math.max(140, Math.round(ia.origW + dx)), h: Math.max(80, Math.round(ia.origH + dy)) }
              : n
          );
          updateDocScratchpad({ notes: next });
        } else if (ia.kind === 'card') {
          const next = (cur.cards ?? []).map((c) =>
            c.id === ia.id
              ? { ...c, x: Math.max(0, Math.round(ia.origX + dx)), y: Math.max(0, Math.round(ia.origY + dy)) }
              : c
          );
          updateDocScratchpad({ cards: next });
        } else if (ia.kind === 'image') {
          const next = (cur.images ?? []).map((im) =>
            im.id === ia.id
              ? ia.mode === 'move'
                ? { ...im, x: Math.max(0, Math.round(ia.origX + dx)), y: Math.max(0, Math.round(ia.origY + dy)) }
                : { ...im, w: Math.max(120, Math.round(ia.origW + dx)), h: Math.max(90, Math.round(ia.origH + dy)) }
              : im
          );
          updateDocScratchpad({ images: next });
        }
        return;
      }

      const r = resizeRef.current;
      if (r) {
        const maxW = Math.max(460, window.innerWidth - 24);
        const maxH = Math.max(360, window.innerHeight - 64);
        const nextW =
          r.edge === 'r' || r.edge === 'rb'
            ? Math.max(460, Math.min(maxW, Math.round(r.origW + (e.clientX - r.startX))))
            : r.origW;
        const nextH =
          r.edge === 'b' || r.edge === 'rb'
            ? Math.max(360, Math.min(maxH, Math.round(r.origH + (e.clientY - r.startY))))
            : r.origH;
        setSize({ w: nextW, h: nextH });
        return;
      }

      const d = dragRef.current;
      if (!d) return;
      const nx = Math.max(8, Math.min(window.innerWidth - 180, d.origX + (e.clientX - d.startX)));
      const ny = Math.max(40, Math.min(window.innerHeight - 60, d.origY + (e.clientY - d.startY)));
      setPos({ x: nx, y: ny });
    };
    const onUp = () => {
      dragRef.current = null;
      resizeRef.current = null;
      itemActionRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [updateDocScratchpad]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 2600);
    return () => window.clearTimeout(t);
  }, [feedback]);

  if (!embedded && !showScratchpad) return null;

  const isDrawingMode = tool !== 'select';

  const pushUndoSnapshot = () => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    undoStackRef.current.push(cvs.toDataURL('image/png'));
    if (undoStackRef.current.length > 25) undoStackRef.current.shift();
    redoStackRef.current = [];
    setHistoryLen({ undo: undoStackRef.current.length, redo: 0 });
  };

  const commitCanvasToStore = () => {
    const cvs = canvasRef.current;
    if (cvs) {
      updateDocScratchpad({ drawingDataUrl: cvs.toDataURL('image/png') });
    }
  };

  const handleUndoDraw = () => {
    const cvs = canvasRef.current;
    const ctx = cvs?.getContext('2d');
    if (!cvs || !ctx || undoStackRef.current.length === 0) return;
    redoStackRef.current.push(cvs.toDataURL('image/png'));
    const prevUrl = undoStackRef.current.pop()!;
    setHistoryLen({ undo: undoStackRef.current.length, redo: redoStackRef.current.length });
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cvs.width, cvs.height);
      ctx.drawImage(img, 0, 0, cvs.width, cvs.height);
      updateDocScratchpad({ drawingDataUrl: prevUrl });
    };
    img.src = prevUrl;
  };

  const handleRedoDraw = () => {
    const cvs = canvasRef.current;
    const ctx = cvs?.getContext('2d');
    if (!cvs || !ctx || redoStackRef.current.length === 0) return;
    undoStackRef.current.push(cvs.toDataURL('image/png'));
    const nextUrl = redoStackRef.current.pop()!;
    setHistoryLen({ undo: undoStackRef.current.length, redo: redoStackRef.current.length });
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cvs.width, cvs.height);
      ctx.drawImage(img, 0, 0, cvs.width, cvs.height);
      updateDocScratchpad({ drawingDataUrl: nextUrl });
    };
    img.src = nextUrl;
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const cvs = canvasRef.current!;
    const rect = cvs.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * cvs.width,
      y: ((e.clientY - rect.top) / rect.height) * cvs.height,
    };
  };

  const clearPreview = () => {
    const pCtx = previewCanvasRef.current?.getContext('2d');
    if (pCtx) pCtx.clearRect(0, 0, BOARD_W, BOARD_H);
  };

  const handleDrawDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingMode) return;
    const pt = getCanvasPoint(e);

    if (tool === 'eyedropper') {
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        const px = ctx.getImageData(
          Math.max(0, Math.min(BOARD_W - 1, Math.round(pt.x))),
          Math.max(0, Math.min(BOARD_H - 1, Math.round(pt.y))),
          1,
          1
        ).data;
        const hex = rgbToHex(px[0], px[1], px[2]);
        setPenColor(hex);
        setTool('pen');
        setFeedback(`已吸取颜色 ${hex}`);
      }
      return;
    }

    if (tool === 'curve' && curvePending) {
      pushUndoSnapshot();
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        drawShape(ctx, 'curve', curvePending.p0, curvePending.p1, penColor, penSize, dashed, pt);
      }
      clearPreview();
      setCurvePending(null);
      commitCanvasToStore();
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    startPtRef.current = pt;
    lastPtRef.current = pt;

    if (tool === 'pen' || tool === 'eraser') {
      pushUndoSnapshot();
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.beginPath();
        const r = (tool === 'eraser' ? penSize * 3.5 : penSize) / 2;
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.fillStyle = tool === 'eraser' ? '#ffffff' : penColor;
        ctx.fill();
      }
    }
  };

  const handleDrawMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingMode) return;
    const pt = getCanvasPoint(e);

    if (tool === 'curve' && curvePending) {
      const pCtx = previewCanvasRef.current?.getContext('2d');
      if (pCtx) {
        pCtx.clearRect(0, 0, BOARD_W, BOARD_H);
        drawShape(pCtx, 'curve', curvePending.p0, curvePending.p1, penColor, penSize, dashed, pt);
        pCtx.save();
        pCtx.strokeStyle = '#38bdf8';
        pCtx.lineWidth = 1.2;
        pCtx.setLineDash([4, 4]);
        pCtx.beginPath();
        pCtx.moveTo(curvePending.p0.x, curvePending.p0.y);
        pCtx.lineTo(pt.x, pt.y);
        pCtx.lineTo(curvePending.p1.x, curvePending.p1.y);
        pCtx.stroke();
        pCtx.fillStyle = '#0284c7';
        pCtx.beginPath();
        pCtx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        pCtx.fill();
        pCtx.restore();
      }
      return;
    }

    if (tool === 'eraser') {
      const pCtx = previewCanvasRef.current?.getContext('2d');
      if (pCtx) {
        pCtx.clearRect(0, 0, BOARD_W, BOARD_H);
        pCtx.save();
        pCtx.strokeStyle = '#64748b';
        pCtx.lineWidth = 1.2;
        pCtx.beginPath();
        pCtx.arc(pt.x, pt.y, (penSize * 3.5) / 2, 0, Math.PI * 2);
        pCtx.stroke();
        pCtx.restore();
      }
    }

    if (!drawingRef.current || !startPtRef.current || !lastPtRef.current) return;

    if (tool === 'pen' || tool === 'eraser') {
      const ctx = canvasRef.current?.getContext('2d');
      if (!ctx) return;
      ctx.beginPath();
      ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.strokeStyle = tool === 'eraser' ? '#ffffff' : penColor;
      ctx.lineWidth = tool === 'eraser' ? penSize * 3.5 : penSize;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      lastPtRef.current = pt;
      return;
    }

    const pCtx = previewCanvasRef.current?.getContext('2d');
    if (pCtx) {
      pCtx.clearRect(0, 0, BOARD_W, BOARD_H);
      const endPt =
        tool === 'line' || tool === 'arrow' ? snapAnglePt(startPtRef.current, pt, e.shiftKey) : pt;
      drawShape(
        pCtx,
        tool === 'curve' ? 'line' : tool,
        startPtRef.current,
        endPt,
        penColor,
        penSize,
        dashed
      );
    }
  };

  const handleDrawUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const start = startPtRef.current;
    startPtRef.current = null;
    lastPtRef.current = null;

    if (tool === 'pen' || tool === 'eraser') {
      commitCanvasToStore();
      return;
    }

    if (!start) return;
    const rawEnd = getCanvasPoint(e);
    const end = tool === 'line' || tool === 'arrow' ? snapAnglePt(start, rawEnd, e.shiftKey) : rawEnd;

    if (Math.hypot(end.x - start.x, end.y - start.y) < 3) {
      clearPreview();
      return;
    }

    if (tool === 'curve') {
      setCurvePending({ p0: start, p1: end });
      return;
    }

    pushUndoSnapshot();
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      drawShape(ctx, tool, start, end, penColor, penSize, dashed);
    }
    clearPreview();
    commitCanvasToStore();
  };

  const handleClearDrawing = () => {
    pushUndoSnapshot();
    const cvs = canvasRef.current;
    if (cvs) {
      const ctx = cvs.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cvs.width, cvs.height);
      }
    }
    clearPreview();
    setCurvePending(null);
    updateDocScratchpad({ drawingDataUrl: undefined });
    setFeedback('已清空手绘笔迹');
  };

  const handleAddTextNote = () => {
    const sc = boardScrollRef.current;
    const nextNote: CanvasScratchpadNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      text: '',
      x: (sc?.scrollLeft ?? 0) + 28 + (notes.length % 5) * 24,
      y: (sc?.scrollTop ?? 0) + 28 + (notes.length % 5) * 24,
      w: 240,
      h: 120,
      createdAt: new Date().toISOString(),
    };
    syncMergedText([...notes, nextNote]);
    setTool('select');
    setFeedback('已添加文字便签');
  };

  const handleAddNodeCard = (node: CanvasNode) => {
    const card = buildCardFromNode(node, cards.length % 5);
    updateDocScratchpad({ cards: [...cards, card] });
    setShowNodePicker(false);
    setTool('select');
    setFeedback(`已添加物质卡片「${card.title}」`);
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file, idx) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        const sc = boardScrollRef.current;
        const cur = useWorkspaceStore.getState().doc.scratchpad ?? EMPTY_SCRATCHPAD;
        const nextImg: CanvasScratchpadImage = {
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          dataUrl: reader.result,
          x: (sc?.scrollLeft ?? 0) + 40 + ((cur.images.length + idx) % 5) * 24,
          y: (sc?.scrollTop ?? 0) + 40 + ((cur.images.length + idx) % 5) * 24,
          w: 260,
          h: 185,
          createdAt: new Date().toISOString(),
        };
        updateDocScratchpad({ images: [...cur.images, nextImg] });
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
    setTool('select');
    setFeedback('已插入图片到草稿页');
  };

  const handleCaptureCanvasSnapshot = () => {
    const main = document.querySelector<HTMLElement>('main');
    if (!main) {
      setFeedback('未检测到可截取的画布区域，可按 Ctrl+V 粘贴截图');
      return;
    }
    const r = main.getBoundingClientRect();
    void captureViewportRegionToPng({
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
    }).then((dataUrl) => {
      const sc = boardScrollRef.current;
      const cur = useWorkspaceStore.getState().doc.scratchpad ?? EMPTY_SCRATCHPAD;
      const nextImg: CanvasScratchpadImage = {
        id: `snap-${Date.now()}`,
        name: `画布快照 ${new Date().toLocaleTimeString()}`,
        dataUrl,
        x: (sc?.scrollLeft ?? 0) + 36,
        y: (sc?.scrollTop ?? 0) + 36,
        w: 300,
        h: 200,
        createdAt: new Date().toISOString(),
      };
      updateDocScratchpad({ images: [...cur.images, nextImg] });
      setTool('select');
      setFeedback('已截取画布并贴入草稿页');
    });
  };

  const handleExportHtml = async () => {
    const safeTitle = (docTitle || '画布').replace(/[\\/:*?"<>|]/g, '_');
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const notesText = notes
      .map((n) => n.text.trim())
      .filter(Boolean)
      .join('\n\n');
    const finalText = notesText || scratchpad.text.trim();
    const cardsHtml =
      cards.length > 0
        ? `<h2>物质卡片 (${cards.length})</h2><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;">${cards
            .map(
              (c) =>
                `<div style="border:1px solid #cbd5e1;border-radius:6px;padding:10px;background:#f8fafc;"><strong>${esc(c.title)}</strong><div style="font-size:12px;color:#475569;margin-top:4px;">${esc(c.formula || '')}${c.molecularWeight ? ` · MW ${c.molecularWeight}` : ''}</div>${c.note ? `<div style="font-size:12px;color:#334155;margin-top:6px;">${esc(c.note)}</div>` : ''}</div>`
            )
            .join('')}</div>`
        : '';
    const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${esc(docTitle)} - 草稿纸</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 860px; margin: 32px auto; padding: 0 20px; color: #1e293b; line-height: 1.6; }
  h1 { font-size: 20px; border-bottom: 2px solid #0f172a; padding-bottom: 8px; }
  pre { white-space: pre-wrap; background: #f8fafc; border: 1px solid #e2e8f0; padding: 14px; border-radius: 6px; font-family: inherit; }
  img { max-width: 100%; border: 1px solid #cbd5e1; border-radius: 6px; margin: 10px 0; display: block; }
  .cap { font-size: 12px; color: #64748b; margin-bottom: 14px; }
</style>
</head>
<body>
  <h1>${esc(docTitle)} · 草稿纸</h1>
  ${finalText ? `<h2>文字笔记</h2><pre>${esc(finalText)}</pre>` : ''}
  ${scratchpad.drawingDataUrl ? `<h2>手绘草图</h2><img src="${scratchpad.drawingDataUrl}" alt="手绘草图" />` : ''}
  ${cardsHtml}
  ${
    images.length > 0
      ? `<h2>截图与图片 (${images.length})</h2>${images
          .map(
            (im) =>
              `<img src="${im.dataUrl}" alt="${esc(im.name)}" /><div class="cap">${esc(im.name)}</div>`
          )
          .join('')}`
      : ''
  }
</body>
</html>`;
    await saveTextFile(`${safeTitle}-草稿纸.html`, 'HTML 网页文件 (.html)', ['html'], html);
    setFeedback('已导出草稿纸 (.html)');
  };

  const handleExportMd = async () => {
    const safeTitle = (docTitle || '画布').replace(/[\\/:*?"<>|]/g, '_');
    const notesText = notes
      .map((n) => n.text.trim())
      .filter(Boolean)
      .join('\n\n');
    const lines = [`# ${docTitle} · 草稿纸`, '', notesText || scratchpad.text || '（无文字笔记）', ''];
    if (cards.length > 0) {
      lines.push('## 物质卡片', '');
      for (const c of cards) {
        lines.push(
          `- **${c.title}**（${c.formula || '—'}${c.molecularWeight ? ` · MW ${c.molecularWeight}` : ''}）${c.note ? `：${c.note}` : ''}`
        );
      }
      lines.push('');
    }
    if (scratchpad.drawingDataUrl) {
      lines.push('## 手绘草图', '', `![手绘草图](${scratchpad.drawingDataUrl})`, '');
    }
    if (images.length > 0) {
      lines.push('## 截图与图片', '');
      for (const im of images) {
        lines.push(`### ${im.name}`, '', `![${im.name}](${im.dataUrl})`, '');
      }
    }
    await saveTextFile(`${safeTitle}-草稿纸.md`, 'Markdown 文档 (.md)', ['md'], lines.join('\n'));
    setFeedback('已导出草稿纸 (.md)');
  };

  // 全屏框选截图遮罩
  if (isSnipping) {
    const selRect = snipBox
      ? {
          left: Math.min(snipBox.x0, snipBox.x1),
          top: Math.min(snipBox.y0, snipBox.y1),
          width: Math.abs(snipBox.x1 - snipBox.x0),
          height: Math.abs(snipBox.y1 - snipBox.y0),
        }
      : null;

    return (
      <div
        data-snip-overlay="true"
        onPointerDown={(e) => {
          e.preventDefault();
          snipDragRef.current = { x0: e.clientX, y0: e.clientY };
          setSnipBox({ x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY });
        }}
        onPointerMove={(e) => {
          if (!snipDragRef.current) return;
          setSnipBox({
            x0: snipDragRef.current.x0,
            y0: snipDragRef.current.y0,
            x1: e.clientX,
            y1: e.clientY,
          });
        }}
        onPointerUp={async () => {
          if (!snipDragRef.current) return;
          snipDragRef.current = null;
          if (!selRect || selRect.width < 12 || selRect.height < 12) {
            setSnipBox(null);
            return;
          }
          const rectCopy = { ...selRect };
          setIsSnipping(false);
          setSnipBox(null);
          await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
          try {
            const dataUrl = await captureViewportRegionToPng(rectCopy);
            const sc = boardScrollRef.current;
            const cur = useWorkspaceStore.getState().doc.scratchpad ?? EMPTY_SCRATCHPAD;
            const nextImg: CanvasScratchpadImage = {
              id: `snip-${Date.now()}`,
              name: `框选截图 ${Math.round(rectCopy.width)}×${Math.round(rectCopy.height)}`,
              dataUrl,
              x: (sc?.scrollLeft ?? 0) + 32,
              y: (sc?.scrollTop ?? 0) + 32,
              w: Math.max(180, Math.min(360, Math.round(rectCopy.width * 0.75))),
              h: Math.max(120, Math.min(280, Math.round(rectCopy.height * 0.75))),
              createdAt: new Date().toISOString(),
            };
            updateDocScratchpad({ images: [...cur.images, nextImg] });
            setTool('select');
            setFeedback(`已框选截图并贴入草稿页 (${Math.round(rectCopy.width)}×${Math.round(rectCopy.height)})`);
          } catch {
            setFeedback('框选截图失败，可按 Ctrl+V 粘贴截图');
          }
        }}
        className="fixed inset-0 z-[200] cursor-crosshair select-none"
        style={{ backgroundColor: selRect ? 'transparent' : 'rgba(15, 23, 42, 0.35)' }}
      >
        <div className="fixed top-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 bg-slate-900/95 text-slate-100 text-xs border cb-border-accent-soft shadow-lg flex items-center gap-3 pointer-events-auto">
          <Crop className="w-3.5 h-3.5 cb-text-accent" />
          <span>按住鼠标左键拖动画框截取区域 · 按 Esc 取消</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsSnipping(false);
              setSnipBox(null);
              snipDragRef.current = null;
            }}
            className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
          >
            取消
          </button>
        </div>
        {selRect && (
          <div
            style={{
              position: 'fixed',
              left: selRect.left,
              top: selRect.top,
              width: selRect.width,
              height: selRect.height,
              boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.45)',
            }}
            className="border-2 cb-border-accent-soft pointer-events-none"
          >
            <div className="absolute -top-6 left-0 px-1.5 py-0.5 cb-bg-accent-solid text-white text-[10px] font-mono whitespace-nowrap">
              {Math.round(selRect.width)} × {Math.round(selRect.height)} px
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      data-layer={embedded ? 'drawer' : 'modal'}
      data-scratchpad-dropzone="true"
      style={
        embedded
          ? undefined
          : {
              position: 'fixed',
              left: pos?.x ?? 100,
              top: pos?.y ?? 70,
              width: Math.min(size.w, typeof window !== 'undefined' ? window.innerWidth - 24 : size.w),
              height: Math.min(size.h, typeof window !== 'undefined' ? window.innerHeight - 64 : size.h),
              zIndex: 60,
            }
      }
      className={`${
        embedded
          ? 'relative flex-1 min-h-0 w-full h-full'
          : 'cb-bauhaus-card shadow-2xl'
      } bg-[var(--cb-surface)] text-[var(--cb-ink)] flex flex-col overflow-hidden transition-shadow ${
        dropHover.active ? 'ring-2 cb-ring-accent shadow-sky-500/30' : ''
      }`}
    >
      {/* 拖入主画布物质卡片提示遮罩 */}
      {dropHover.active && (
        <div className="absolute inset-0 z-40 cb-bg-accent-soft backdrop-blur-[1px] border-2 border-dashed cb-border-accent-soft flex items-center justify-center pointer-events-none">
          <div className="px-4 py-2 bg-slate-900/95 cb-text-accent text-xs font-medium shadow-lg flex items-center gap-2">
            <FlaskConical className="w-4 h-4 cb-text-accent" />
            松手即可将 {dropHover.count} 张物质卡片复制到当前草稿页
          </div>
        </div>
      )}

      {/* 可拖拽标题栏（嵌入槽位/浮窗时仅保留紧凑操作条） */}
      {!embedded ? (
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: pos?.x ?? 100,
            origY: pos?.y ?? 70,
          };
        }}
        className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-900 text-slate-100 cursor-move select-none border-b border-slate-800 shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
          <FileText className="w-3.5 h-3.5 cb-text-accent shrink-0" />
          <span className="text-xs font-semibold truncate">草稿纸 · {docTitle}</span>
          {feedback && <span className="text-[11px] cb-text-success truncate">{feedback}</span>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              const res = favoriteCurrentScratchpad();
              setFeedback(res.message);
            }}
            className="px-2 py-0.5 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 transition-colors"
            title="独立收藏当前草稿（写入 data/favorites.json，移除原项目不丢失）"
          >
            收藏草稿
          </button>
          <button
            type="button"
            onClick={() => void handleExportHtml()}
            className="px-2 py-0.5 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 transition-colors"
            title="导出为独立 HTML"
          >
            <Download className="w-3 h-3" />
            HTML
          </button>
          <button
            type="button"
            onClick={() => void handleExportMd()}
            className="px-2 py-0.5 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 transition-colors"
            title="导出为 Markdown"
          >
            MD
          </button>
          <button
            type="button"
            onClick={() => setShowScratchpad(false)}
            className="p-1 hover:cb-bg-danger-soft-hover text-slate-300 hover:cb-text-danger transition-colors"
            title="关闭草稿纸"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      ) : (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-[var(--cb-surface-alt)] border-b border-[color:var(--cb-border)] shrink-0 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setShowCanvasDir((v) => !v)}
              className="px-1.5 py-0.5 bg-[var(--cb-surface)] border border-[color:var(--cb-border)] hover:border-[color:var(--cb-accent)] inline-flex items-center gap-1 shrink-0"
              title="展开 / 折叠左侧分画布草稿目录"
            >
              <FolderOpen className="w-3 h-3" />
              目录
            </button>
            <span className="text-[var(--cb-ink-muted)] truncate">
              {feedback || `草稿页 · ${docTitle}`}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                const res = favoriteCurrentScratchpad();
                setFeedback(res.message);
              }}
              className="px-1.5 py-0.5 bg-[var(--cb-surface)] border border-[color:var(--cb-border)] hover:border-[color:var(--cb-accent)]"
              title="独立收藏当前草稿（写入 data/favorites.json，移除原项目不丢失）"
            >
              收藏草稿
            </button>
            <button
              type="button"
              onClick={() => void handleExportHtml()}
              className="px-1.5 py-0.5 bg-[var(--cb-surface)] border border-[color:var(--cb-border)] hover:border-[color:var(--cb-accent)] inline-flex items-center gap-1"
              title="导出为独立 HTML"
            >
              <Download className="w-3 h-3" />
              HTML
            </button>
            <button
              type="button"
              onClick={() => void handleExportMd()}
              className="px-1.5 py-0.5 bg-[var(--cb-surface)] border border-[color:var(--cb-border)] hover:border-[color:var(--cb-accent)]"
              title="导出为 Markdown"
            >
              MD
            </button>
          </div>
        </div>
      )}

      {/* 统一工具栏（同一页内自由混排：选择移动 + 绘图工具 + 插入文字/物质/截图） */}
      <div className="px-2.5 py-1.5 border-b border-[var(--cb-border)] bg-[var(--cb-surface-alt)] space-y-1.5 shrink-0 text-[11px]">
        {/* 第一行：交互与绘图工具 + 撤销重做 */}
        <div className="flex items-center justify-between gap-1 flex-wrap">
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                { id: 'select', label: '选择', icon: MousePointer2 },
                { id: 'pen', label: '画笔', icon: PenTool },
                { id: 'line', label: '直线', icon: Minus },
                { id: 'curve', label: '曲线', icon: Spline },
                { id: 'arrow', label: '箭头', icon: ArrowRight },
                { id: 'rect', label: '矩形', icon: Square },
                { id: 'ellipse', label: '椭圆', icon: Circle },
                { id: 'eraser', label: '橡皮', icon: Eraser },
                { id: 'eyedropper', label: '吸管', icon: Pipette },
              ] as Array<{
                id: PadTool;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
              }>
            ).map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTool(item.id);
                    setCurvePending(null);
                    clearPreview();
                  }}
                  className={`px-1.5 py-0.5 inline-flex items-center gap-1 border transition-colors ${
                    active ? 'cb-major-active border-transparent' : 'cb-btn-secondary'
                  }`}
                  title={item.label}
                >
                  <Icon className="w-3 h-3" />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleUndoDraw}
              disabled={historyLen.undo === 0}
              className="cb-btn-secondary p-1 disabled:opacity-40"
              title="撤销笔迹"
            >
              <Undo2 className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={handleRedoDraw}
              disabled={historyLen.redo === 0}
              className="cb-btn-secondary p-1 disabled:opacity-40"
              title="重做笔迹"
            >
              <Redo2 className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={handleClearDrawing}
              className="cb-btn-secondary px-1.5 py-0.5 inline-flex items-center gap-0.5 cb-text-danger"
              title="仅清空手绘笔迹"
            >
              <Trash2 className="w-3 h-3" />
              清画
            </button>
          </div>
        </div>

        {/* 第二行：颜色/粗细/虚线 + 向同页插入文字、物质卡片、框选截图、图片 */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1 flex-wrap">
            {PEN_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => {
                  if (tool === 'select' || tool === 'eraser' || tool === 'eyedropper') setTool('pen');
                  setPenColor(c.value);
                }}
                className={`w-4 h-4 rounded-full border-2 transition-transform ${
                  isDrawingMode && tool !== 'eraser' && penColor.toLowerCase() === c.value
                    ? 'scale-115 cb-border-accent-soft'
                    : 'border-slate-300'
                }`}
                style={{ backgroundColor: c.value }}
                title={c.label}
              />
            ))}
            <label
              className="inline-flex items-center gap-1 px-1 py-0.5 border border-[var(--cb-border)] bg-[var(--cb-surface)] cursor-pointer hover:cb-border-accent-soft"
              title="自由取色"
            >
              <input
                type="color"
                value={penColor}
                onChange={(e) => {
                  if (tool === 'select' || tool === 'eraser' || tool === 'eyedropper') setTool('pen');
                  setPenColor(e.target.value);
                }}
                className="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer"
              />
              <span className="font-mono text-[10px] text-[var(--cb-ink-muted)] uppercase">
                {penColor}
              </span>
            </label>
            <input
              type="range"
              min={1}
              max={20}
              step={0.5}
              value={penSize}
              onChange={(e) => setPenSize(Number(e.target.value))}
              className="w-16 cb-accent-accent ml-1"
              title={`笔宽 ${penSize}px`}
            />
            <span className="font-mono text-[10px] text-[var(--cb-ink-muted)] w-6">{penSize}</span>
            <button
              type="button"
              onClick={() => setDashed((v) => !v)}
              className={`px-1.5 py-0.5 border ${
                dashed ? 'cb-major-active border-transparent' : 'cb-btn-secondary'
              }`}
              title="切换实线/虚线"
            >
              {dashed ? '虚线' : '实线'}
            </button>
          </div>

          <div className="flex items-center gap-1 flex-wrap relative">
            <button
              type="button"
              onClick={handleAddTextNote}
              className="cb-btn-secondary px-1.5 py-0.5 inline-flex items-center gap-1"
              title="在草稿页中添加可拖动文字框"
            >
              <Type className="w-3 h-3 cb-text-accent" />
              +文字
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNodePicker((v) => !v)}
                className="cb-btn-secondary px-1.5 py-0.5 inline-flex items-center gap-1"
                title="从当前画布添加物质卡片（也可直接从画布拖进来复制）"
              >
                <FlaskConical className="w-3 h-3 cb-text-success" />
                +物质
              </button>
              {showNodePicker && (
                <div className="absolute right-0 top-full mt-1 w-48 max-h-52 overflow-y-auto bg-slate-900 border border-slate-700 shadow-xl z-50 p-1 space-y-0.5 text-slate-200">
                  {docNodes.length === 0 ? (
                    <div className="px-2 py-1.5 text-[11px] text-slate-400">画布暂无物质节点</div>
                  ) : (
                    docNodes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => handleAddNodeCard(n)}
                        className="w-full text-left px-2 py-1 text-[11px] hover:bg-slate-800 truncate"
                      >
                        {n.title}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsSnipping(true)}
              className="cb-major-active px-1.5 py-0.5 inline-flex items-center gap-1"
              title="框选任意区域截图贴入草稿页"
            >
              <Crop className="w-3 h-3" />
              框选截图
            </button>
            <button
              type="button"
              onClick={handleCaptureCanvasSnapshot}
              className="cb-btn-secondary px-1.5 py-0.5 inline-flex items-center gap-1"
              title="截取主画布贴入草稿页"
            >
              <Camera className="w-3 h-3" />
              截画布
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="cb-btn-secondary px-1.5 py-0.5 inline-flex items-center gap-1"
              title="插入本地图片（也支持直接 Ctrl+V 粘贴截图）"
            >
              <ImagePlus className="w-3 h-3" />
              插图
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleUploadImage}
              className="hidden"
            />
          </div>
        </div>

        {curvePending && (
          <div className="text-[11px] cb-text-accent cb-bg-accent-soft px-2 py-0.5 border cb-border-accent-soft">
            曲线弯曲中：移动鼠标调整弧度，单击落笔确认（Esc 取消）
          </div>
        )}
      </div>

  {/* 单页自由混排草稿画布（左侧分画布项目目录 + 右侧当前画布草稿区） */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {showCanvasDir && <ScratchpadCanvasDirectory />}
        <div
          ref={boardScrollRef}
          className="relative flex-1 overflow-auto bg-slate-100"
          onClick={() => {
            if (showNodePicker) setShowNodePicker(false);
          }}
        >
        <div
          className="relative bg-white shadow-inner"
          style={{ width: BOARD_W, height: BOARD_H }}
        >
          {/* 1. 底层持久手绘画布 */}
          <canvas
            ref={canvasRef}
            width={BOARD_W}
            height={BOARD_H}
            className="absolute inset-0 block"
          />

          {/* 2. 文字便签块 */}
          {notes.map((n) => (
            <div
              key={n.id}
              style={{
                left: n.x,
                top: n.y,
                width: n.w,
                height: n.h,
                zIndex: isDrawingMode ? 5 : 20,
              }}
              className={`absolute flex flex-col cb-bg-warn-soft border cb-border-warn-soft shadow-sm text-slate-800 ${
                isDrawingMode ? 'pointer-events-none' : ''
              }`}
            >
              <div
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  e.stopPropagation();
                  itemActionRef.current = {
                    kind: 'note',
                    mode: 'move',
                    id: n.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: n.x,
                    origY: n.y,
                    origW: n.w,
                    origH: n.h,
                  };
                }}
                className="flex items-center justify-between px-1.5 py-0.5 cb-bg-warn-soft border-b cb-border-warn-soft cursor-move select-none text-[10px] cb-text-warn"
              >
                <span>文字笔记</span>
                <button
                  type="button"
                  onClick={() => syncMergedText(notes.filter((x) => x.id !== n.id))}
                  className="p-0.5 hover:cb-text-danger"
                  title="删除文字块"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <textarea
                value={n.text}
                onChange={(e) => {
                  const val = e.target.value;
                  syncMergedText(notes.map((x) => (x.id === n.id ? { ...x, text: val } : x)));
                }}
                placeholder="输入笔记…"
                className="flex-1 w-full resize-none bg-transparent p-1.5 text-xs leading-relaxed text-slate-800 focus:outline-none"
              />
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  itemActionRef.current = {
                    kind: 'note',
                    mode: 'resize',
                    id: n.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: n.x,
                    origY: n.y,
                    origW: n.w,
                    origH: n.h,
                  };
                }}
                className="absolute right-0 bottom-0 w-3 h-3 cursor-nwse-resize"
                title="调整文字框大小"
              />
            </div>
          ))}

          {/* 3. 物质卡片 */}
          {cards.map((card, idx) => {
            const cx = card.x ?? 36 + (idx % 4) * 230;
            const cy = card.y ?? 36 + Math.floor(idx / 4) * 190;
            return (
              <div
                key={card.id}
                style={{
                  left: cx,
                  top: cy,
                  width: card.w ?? 210,
                  zIndex: isDrawingMode ? 6 : 22,
                }}
                className={`absolute bg-white/95 border border-slate-300 shadow-md flex flex-col text-slate-800 ${
                  isDrawingMode ? 'pointer-events-none' : ''
                }`}
              >
                <div
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest('button')) return;
                    e.stopPropagation();
                    itemActionRef.current = {
                      kind: 'card',
                      mode: 'move',
                      id: card.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: cx,
                      origY: cy,
                      origW: card.w ?? 210,
                      origH: 170,
                    };
                  }}
                  className="flex items-center justify-between gap-1 px-2 py-1 bg-slate-100 border-b border-slate-200 cursor-move select-none"
                >
                  <span className="text-[11px] font-semibold truncate" title={card.title}>
                    {card.title}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {card.sourceNodeId && docNodes.some((n) => n.id === card.sourceNodeId) && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            selectNode(card.sourceNodeId!);
                            setFeedback(`已定位「${card.title}」`);
                          }}
                          className="px-1 py-0 text-[10px] bg-white border border-slate-300 hover:cb-border-accent-soft"
                          title="定位画布原节点"
                        >
                          定位
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            duplicateNodes([card.sourceNodeId!]);
                            setFeedback(`已复制「${card.title}」到画布`);
                          }}
                          className="px-1 py-0 text-[10px] bg-white border border-slate-300 hover:cb-border-accent-soft"
                          title="复制到画布"
                        >
                          放回
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        updateDocScratchpad({ cards: cards.filter((x) => x.id !== card.id) })
                      }
                      className="p-0.5 cb-text-danger hover:cb-bg-danger-soft-hover"
                      title="移除卡片"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="h-24 bg-white flex items-center justify-center overflow-hidden px-1">
                  {(() => {
                    const vb = computeMoleculeViewBox(card.graph);
                    return (
                      <svg
                        viewBox={vb}
                        className="w-full h-full"
                        preserveAspectRatio="xMidYMid meet"
                      >
                        <MoleculeSvg
                          graph={card.graph}
                          renderScale={computeViewBoxRenderScale(vb, 180, 96)}
                          forceExpandSuperatoms
                          interactive={false}
                        />
                      </svg>
                    );
                  })()}
                </div>
                <div className="px-2 py-1 border-t border-slate-100 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                    <span>{card.formula || '—'}</span>
                    {card.molecularWeight ? <span>MW {card.molecularWeight}</span> : null}
                  </div>
                  <input
                    type="text"
                    value={card.note ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateDocScratchpad({
                        cards: cards.map((x) => (x.id === card.id ? { ...x, note: val } : x)),
                      });
                    }}
                    placeholder="备注…"
                    className="w-full px-1 py-0.5 text-[10px] bg-slate-50 border border-slate-200 focus:outline-none focus:cb-border-accent"
                  />
                </div>
              </div>
            );
          })}

          {/* 4. 截图与图片贴纸 */}
          {images.map((im, idx) => {
            const ix = im.x ?? 48 + (idx % 3) * 280;
            const iy = im.y ?? 220 + Math.floor(idx / 3) * 220;
            const iw = im.w ?? 260;
            const ih = im.h ?? 185;
            return (
              <div
                key={im.id}
                style={{
                  left: ix,
                  top: iy,
                  width: iw,
                  height: ih,
                  zIndex: isDrawingMode ? 7 : 21,
                }}
                className={`absolute bg-white border border-slate-300 shadow-md flex flex-col overflow-hidden ${
                  isDrawingMode ? 'pointer-events-none' : ''
                }`}
              >
                <div
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest('button')) return;
                    e.stopPropagation();
                    itemActionRef.current = {
                      kind: 'image',
                      mode: 'move',
                      id: im.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: ix,
                      origY: iy,
                      origW: iw,
                      origH: ih,
                    };
                  }}
                  className="flex items-center justify-between gap-1 px-1.5 py-0.5 bg-slate-100 border-b border-slate-200 cursor-move select-none text-[10px] text-slate-600"
                >
                  <span className="truncate" title={im.name}>
                    {im.name}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateDocScratchpad({ images: images.filter((x) => x.id !== im.id) })
                    }
                    className="p-0.5 cb-text-danger hover:cb-bg-danger-soft-hover"
                    title="删除图片"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <img
                  src={im.dataUrl}
                  alt={im.name}
                  draggable={false}
                  className="flex-1 w-full min-h-0 object-contain bg-white select-none"
                />
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    itemActionRef.current = {
                      kind: 'image',
                      mode: 'resize',
                      id: im.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: ix,
                      origY: iy,
                      origW: iw,
                      origH: ih,
                    };
                  }}
                  className="absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize cb-bg-accent-soft hover:cb-bg-accent-soft-hover"
                  title="拖动调整图片大小"
                />
              </div>
            );
          })}

          {/* 5. 顶层交互绘图预览画布（仅绘图工具激活时接收指针，选择工具时透传给卡片/文字/图片） */}
          <canvas
            ref={previewCanvasRef}
            width={BOARD_W}
            height={BOARD_H}
            onPointerDown={handleDrawDown}
            onPointerMove={handleDrawMove}
            onPointerUp={handleDrawUp}
            onPointerLeave={() => {
              if (tool === 'eraser') clearPreview();
            }}
            style={{ zIndex: isDrawingMode ? 30 : 1 }}
            className={`absolute inset-0 block touch-none ${
              isDrawingMode
                ? tool === 'eyedropper'
                  ? 'pointer-events-auto cursor-copy'
                  : 'pointer-events-auto cursor-crosshair'
                : 'pointer-events-none'
            }`}
          />
        </div>
      </div>
      </div>

      {/* 右边缘、下边缘与右下角窗口自由缩放手柄（仅独立弹窗态） */}
      {!embedded && (
      <>
      <div
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          resizeRef.current = {
            edge: 'r',
            startX: e.clientX,
            startY: e.clientY,
            origW: size.w,
            origH: size.h,
          };
        }}
        className="absolute top-10 right-0 bottom-3 w-1.5 cursor-ew-resize hover:cb-bg-accent-soft-hover transition-colors"
        title="调整宽度"
      />
      <div
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          resizeRef.current = {
            edge: 'b',
            startX: e.clientX,
            startY: e.clientY,
            origW: size.w,
            origH: size.h,
          };
        }}
        className="absolute left-2 right-3 bottom-0 h-1.5 cursor-ns-resize hover:cb-bg-accent-soft-hover transition-colors"
        title="调整高度"
      />
      <div
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          resizeRef.current = {
            edge: 'rb',
            startX: e.clientX,
            startY: e.clientY,
            origW: size.w,
            origH: size.h,
          };
        }}
        className="absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize flex items-end justify-end p-0.5 text-slate-400 hover:cb-text-accent"
        title="拖动调整窗口大小"
      >
        <svg viewBox="0 0 10 10" className="w-2.5 h-2.5" aria-hidden="true">
          <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
      </>
      )}
    </div>
  );
};

/** 草稿纸左侧分画布目录：按当前项目的画布列表展示并快速切换对应草稿 */
const ScratchpadCanvasDirectory: React.FC = () => {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const doc = useWorkspaceStore((s) => s.doc);
  const projectName = useWorkspaceStore((s) => s.projectName);
  const switchTab = useWorkspaceStore((s) => s.switchTab);
  const newTab = useWorkspaceStore((s) => s.newTab);

  return (
    <aside className="w-44 shrink-0 border-r border-slate-800 bg-slate-950/80 flex flex-col min-h-0 select-none">
      <div className="px-2.5 py-2 border-b border-slate-800/80 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <FolderOpen className="w-3.5 h-3.5 cb-text-accent shrink-0" />
          <span
            className="text-[11px] font-semibold text-slate-200 truncate"
            title={projectName}
          >
            {projectName}
          </span>
        </div>
        <button
          type="button"
          onClick={() => newTab()}
          className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:cb-text-accent transition-colors shrink-0"
          title="在当前项目中新建画布"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="px-2 py-1 text-[10px] font-medium text-slate-500 uppercase tracking-wide">
        画布目录 ({tabs.length})
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-1.5 pb-2 space-y-0.5">
        {tabs.map((tab, idx) => {
          const isActive = tab.id === activeTabId;
          const tabDoc = isActive ? doc : tab.doc;
          const title = (tabDoc?.title || tab.title || `画布 ${idx + 1}`).trim();
          const sp = tabDoc?.scratchpad;
          const noteCount = sp?.notes?.length ?? 0;
          const cardCount = sp?.cards?.length ?? 0;
          const imgCount = sp?.images?.length ?? 0;
          const hasDrawing = Boolean(sp?.drawingDataUrl);
          const hasText = Boolean(sp?.text?.trim());
          const hasAnyDraft = noteCount > 0 || cardCount > 0 || imgCount > 0 || hasDrawing || hasText;
          const draftItems = noteCount + cardCount + imgCount + (hasDrawing ? 1 : 0);

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (!isActive) switchTab(tab.id);
              }}
              className={`w-full text-left px-2 py-1.5 rounded-md border transition-colors flex flex-col gap-0.5 ${
                isActive
                  ? 'cb-bg-accent-soft cb-border-accent-soft cb-text-accent'
                  : 'bg-transparent border-transparent text-slate-300 hover:bg-slate-800/70 hover:text-slate-100'
              }`}
              title={`${title}${hasAnyDraft ? '（含草稿记录）' : '（暂无草稿）'}`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-medium truncate">{title}</span>
                {hasAnyDraft && (
                  <FileText
                    className="w-3 h-3 cb-text-warn shrink-0"
                    aria-label="此画布包含笔记或涂鸦"
                  />
                )}
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span>{tabDoc?.nodes?.length ?? 0} 分子</span>
                <span>{draftItems > 0 ? `${draftItems} 项草稿` : hasText ? '含文本' : '空白草稿'}</span>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
};

