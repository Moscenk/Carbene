import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Eraser,
  FileText,
  GripHorizontal,
  ImagePlus,
  PenTool,
  Trash2,
  X,
} from 'lucide-react';
import { saveTextFile } from '../kernel/kernelBridge';
import type { CanvasScratchpad, CanvasScratchpadImage } from '../kernel/types';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

type ScratchTab = 'notes' | 'draw' | 'images';

const PEN_COLORS = [
  { label: '墨黑', value: '#1e293b' },
  { label: '群青', value: '#1d4ed8' },
  { label: '朱红', value: '#dc2626' },
  { label: '翠绿', value: '#15803d' },
  { label: '琥珀', value: '#d97706' },
];

const EMPTY_SCRATCHPAD: CanvasScratchpad = {
  text: '',
  drawingDataUrl: undefined,
  images: [],
};

export const ScratchpadModal: React.FC = () => {
  const showScratchpad = useWorkspaceStore((s) => s.showScratchpad);
  const setShowScratchpad = useWorkspaceStore((s) => s.setShowScratchpad);
  const docId = useWorkspaceStore((s) => s.doc.id);
  const docTitle = useWorkspaceStore((s) => s.doc.title);
  const scratchpad = useWorkspaceStore((s) => s.doc.scratchpad) ?? EMPTY_SCRATCHPAD;
  const updateDocScratchpad = useWorkspaceStore((s) => s.updateDocScratchpad);

  const [tab, setTab] = useState<ScratchTab>('notes');
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [penColor, setPenColor] = useState<string>('#1e293b');
  const [penSize, setPenSize] = useState<number>(2.5);
  const [isEraser, setIsEraser] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<boolean>(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 打开时居中定位
  useEffect(() => {
    if (!showScratchpad) return;
    if (pos === null) {
      const w = Math.min(600, window.innerWidth - 32);
      const h = Math.min(480, window.innerHeight - 96);
      setPos({
        x: Math.max(16, Math.round((window.innerWidth - w) / 2)),
        y: Math.max(56, Math.round((window.innerHeight - h) / 2)),
      });
    }
  }, [showScratchpad, pos]);

  // 同步绘图层到 canvas
  useEffect(() => {
    if (!showScratchpad || tab !== 'draw') return;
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
  }, [showScratchpad, tab, docId, scratchpad.drawingDataUrl]);

  // 全局粘贴截图（在草稿纸打开时支持 Ctrl+V 贴图）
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
            const nextImg: CanvasScratchpadImage = {
              id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: `粘贴截图 ${new Date().toLocaleTimeString()}`,
              dataUrl: reader.result,
              createdAt: new Date().toISOString(),
            };
            const cur = useWorkspaceStore.getState().doc.scratchpad ?? EMPTY_SCRATCHPAD;
            updateDocScratchpad({ images: [...cur.images, nextImg] });
            setTab('images');
            setFeedback('已粘贴截图并随当前画布保存');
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

  // 标题栏拖拽
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const nx = Math.max(8, Math.min(window.innerWidth - 180, d.origX + (e.clientX - d.startX)));
      const ny = Math.max(40, Math.min(window.innerHeight - 60, d.origY + (e.clientY - d.startY)));
      setPos({ x: nx, y: ny });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 2600);
    return () => window.clearTimeout(t);
  }, [feedback]);

  if (!showScratchpad) return null;

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cvs = canvasRef.current!;
    const rect = cvs.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * cvs.width,
      y: ((e.clientY - rect.top) / rect.height) * cvs.height,
    };
  };

  const handleDrawDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPtRef.current = pt;
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, (isEraser ? penSize * 3 : penSize) / 2, 0, Math.PI * 2);
      ctx.fillStyle = isEraser ? '#ffffff' : penColor;
      ctx.fill();
    }
  };

  const handleDrawMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.strokeStyle = isEraser ? '#ffffff' : penColor;
    ctx.lineWidth = isEraser ? penSize * 4 : penSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handleDrawUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    const cvs = canvasRef.current;
    if (cvs) {
      updateDocScratchpad({ drawingDataUrl: cvs.toDataURL('image/png') });
    }
  };

  const handleClearCanvas = () => {
    const cvs = canvasRef.current;
    if (cvs) {
      const ctx = cvs.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cvs.width, cvs.height);
      }
    }
    updateDocScratchpad({ drawingDataUrl: undefined });
    setFeedback('已清空绘图区');
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        const nextImg: CanvasScratchpadImage = {
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          dataUrl: reader.result,
          createdAt: new Date().toISOString(),
        };
        const cur = useWorkspaceStore.getState().doc.scratchpad ?? EMPTY_SCRATCHPAD;
        updateDocScratchpad({ images: [...cur.images, nextImg] });
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
    setFeedback('已插入图片并随当前画布保存');
  };

  const handleCaptureCanvasSnapshot = () => {
    const svg = document.querySelector<SVGSVGElement>('main svg');
    if (!svg) {
      setFeedback('未检测到可截取的画布区域，可直接按 Ctrl+V 粘贴系统截图');
      return;
    }
    try {
      const serializer = new XMLSerializer();
      const xml = serializer.serializeToString(svg);
      const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
      const nextImg: CanvasScratchpadImage = {
        id: `snap-${Date.now()}`,
        name: `画布快照 ${new Date().toLocaleTimeString()}`,
        dataUrl,
        createdAt: new Date().toISOString(),
      };
      updateDocScratchpad({ images: [...scratchpad.images, nextImg] });
      setTab('images');
      setFeedback('已截取当前画布快照');
    } catch {
      setFeedback('截取失败，请按 Ctrl+V 直接粘贴截图');
    }
  };

  const handleExportHtml = async () => {
    const safeTitle = (docTitle || '画布').replace(/[\\/:*?"<>|]/g, '_');
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
  ${scratchpad.text.trim() ? `<h2>文字笔记</h2><pre>${esc(scratchpad.text)}</pre>` : ''}
  ${scratchpad.drawingDataUrl ? `<h2>手绘草图</h2><img src="${scratchpad.drawingDataUrl}" alt="手绘草图" />` : ''}
  ${
    scratchpad.images.length > 0
      ? `<h2>截图与图片 (${scratchpad.images.length})</h2>${scratchpad.images
          .map((im) => `<img src="${im.dataUrl}" alt="${esc(im.name)}" /><div class="cap">${esc(im.name)}</div>`)
          .join('')}`
      : ''
  }
</body>
</html>`;
    await saveTextFile(`${safeTitle}-草稿纸.html`, 'HTML 网页文件 (.html)', ['html'], html);
    setFeedback('已导出独立草稿纸 (.html)');
  };

  const handleExportMd = async () => {
    const safeTitle = (docTitle || '画布').replace(/[\\/:*?"<>|]/g, '_');
    const lines = [
      `# ${docTitle} · 草稿纸`,
      '',
      scratchpad.text || '（无文字笔记）',
      '',
    ];
    if (scratchpad.drawingDataUrl) {
      lines.push('## 手绘草图', '', `![手绘草图](${scratchpad.drawingDataUrl})`, '');
    }
    if (scratchpad.images.length > 0) {
      lines.push('## 截图与图片', '');
      for (const im of scratchpad.images) {
        lines.push(`### ${im.name}`, '', `![${im.name}](${im.dataUrl})`, '');
      }
    }
    await saveTextFile(`${safeTitle}-草稿纸.md`, 'Markdown 文档 (.md)', ['md'], lines.join('\n'));
    setFeedback('已导出独立草稿纸 (.md)');
  };

  return (
    <div
      ref={panelRef}
      data-layer="modal"
      style={{
        position: 'fixed',
        left: pos?.x ?? 120,
        top: pos?.y ?? 80,
        zIndex: 60,
      }}
      className="cb-bauhaus-card w-[580px] max-w-[92vw] bg-[var(--cb-surface)] text-[var(--cb-ink)] shadow-2xl flex flex-col overflow-hidden"
    >
      {/* 可拖拽标题栏 */}
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: pos?.x ?? 120,
            origY: pos?.y ?? 80,
          };
        }}
        className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-900 text-slate-100 cursor-move select-none border-b border-slate-800"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
          <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold truncate">
            草稿纸 · {docTitle}
          </span>
          <span className="text-[10px] text-slate-400 hidden sm:inline">自动随画布保存</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void handleExportHtml()}
            className="px-2 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 transition-colors"
            title="导出为含图独立 HTML 文件"
          >
            <Download className="w-3 h-3" />
            HTML
          </button>
          <button
            type="button"
            onClick={() => void handleExportMd()}
            className="px-2 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 transition-colors"
            title="导出为 Markdown 文件"
          >
            MD
          </button>
          <button
            type="button"
            onClick={() => setShowScratchpad(false)}
            className="p-1 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 transition-colors"
            title="关闭草稿纸"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 子模式切换栏 */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--cb-border)] bg-[var(--cb-surface-alt)] text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('notes')}
            className={`px-2.5 py-1 inline-flex items-center gap-1 font-medium transition-colors ${
              tab === 'notes' ? 'cb-major-active' : 'cb-btn-ghost'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            文字笔记
          </button>
          <button
            type="button"
            onClick={() => setTab('draw')}
            className={`px-2.5 py-1 inline-flex items-center gap-1 font-medium transition-colors ${
              tab === 'draw' ? 'cb-major-active' : 'cb-btn-ghost'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            自由绘图
          </button>
          <button
            type="button"
            onClick={() => setTab('images')}
            className={`px-2.5 py-1 inline-flex items-center gap-1 font-medium transition-colors ${
              tab === 'images' ? 'cb-major-active' : 'cb-btn-ghost'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            截图/图片
            {scratchpad.images.length > 0 && (
              <span className="font-mono text-[10px] opacity-80">({scratchpad.images.length})</span>
            )}
          </button>
        </div>
        {feedback && <span className="text-[11px] text-emerald-600 truncate">{feedback}</span>}
      </div>

      {/* 主体内容区 */}
      <div className="p-3 h-[340px] flex flex-col min-h-0">
        {tab === 'notes' && (
          <textarea
            value={scratchpad.text}
            onChange={(e) => updateDocScratchpad({ text: e.target.value })}
            placeholder="自由记录反应条件、实验现象、配平思路或备忘…（支持随时按 Ctrl+V 粘贴截图到草稿纸）"
            className="flex-1 w-full resize-none bg-[var(--cb-surface)] border border-[var(--cb-border)] p-2.5 text-xs leading-relaxed text-[var(--cb-ink)] focus:outline-none focus:border-[var(--cb-accent)]"
          />
        )}

        {tab === 'draw' && (
          <div className="flex-1 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
              <div className="flex items-center gap-1.5">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => {
                      setIsEraser(false);
                      setPenColor(c.value);
                    }}
                    className={`w-5 h-5 rounded-full border-2 transition-transform ${
                      !isEraser && penColor === c.value ? 'scale-110 border-sky-500' : 'border-slate-300'
                    }`}
                    style={{ backgroundColor: c.value }}
                    title={c.label}
                  />
                ))}
                <select
                  value={penSize}
                  onChange={(e) => setPenSize(Number(e.target.value))}
                  className="ml-1 px-1.5 py-0.5 text-[11px] bg-[var(--cb-surface)] border border-[var(--cb-border)]"
                  title="画笔粗细"
                >
                  <option value={1.5}>细</option>
                  <option value={2.5}>中</option>
                  <option value={5}>粗</option>
                </select>
                <button
                  type="button"
                  onClick={() => setIsEraser((v) => !v)}
                  className={`px-2 py-0.5 inline-flex items-center gap-1 text-[11px] border ${
                    isEraser ? 'cb-major-active border-transparent' : 'cb-btn-secondary'
                  }`}
                >
                  <Eraser className="w-3 h-3" />
                  橡皮
                </button>
              </div>
              <button
                type="button"
                onClick={handleClearCanvas}
                className="cb-btn-secondary px-2 py-0.5 inline-flex items-center gap-1 text-[11px] text-rose-600"
              >
                <Trash2 className="w-3 h-3" />
                清空
              </button>
            </div>
            <canvas
              ref={canvasRef}
              width={540}
              height={280}
              onPointerDown={handleDrawDown}
              onPointerMove={handleDrawMove}
              onPointerUp={handleDrawUp}
              onPointerLeave={handleDrawUp}
              className="flex-1 w-full bg-white border border-[var(--cb-border)] cursor-crosshair touch-none"
            />
          </div>
        )}

        {tab === 'images' && (
          <div className="flex-1 flex flex-col gap-2 min-h-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="cb-btn-secondary px-2.5 py-1 text-xs inline-flex items-center gap-1"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                添加本地图片
              </button>
              <button
                type="button"
                onClick={handleCaptureCanvasSnapshot}
                className="cb-btn-secondary px-2.5 py-1 text-xs inline-flex items-center gap-1"
              >
                <Camera className="w-3.5 h-3.5" />
                截取画布
              </button>
              <span className="text-[11px] text-[var(--cb-ink-muted)]">
                也可直接按 Ctrl+V 粘贴系统截图
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleUploadImage}
                className="hidden"
              />
            </div>
            {scratchpad.images.length === 0 ? (
              <div className="flex-1 flex items-center justify-center border border-dashed border-[var(--cb-border)] text-xs text-[var(--cb-ink-muted)]">
                暂无截图，点击上方按钮或按 Ctrl+V 粘贴截图
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto grid grid-cols-2 gap-2 pr-1">
                {scratchpad.images.map((im) => (
                  <div
                    key={im.id}
                    className="border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] p-1.5 flex flex-col gap-1"
                  >
                    <img
                      src={im.dataUrl}
                      alt={im.name}
                      className="w-full h-32 object-contain bg-white border border-[var(--cb-border)]"
                    />
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="truncate text-[var(--cb-ink-muted)]">{im.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDocScratchpad({
                            images: scratchpad.images.filter((x) => x.id !== im.id),
                          })
                        }
                        className="p-0.5 text-rose-500 hover:bg-rose-500/15"
                        title="删除图片"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
