import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { MoleculeSvg, computeViewBoxRenderScale } from '../editor2d/MoleculeSvg';
import {
  recognizeStructureFromImage,
  recognizeWithPublicDecimer,
  type OcsrEngineMode,
  type OcsrRecognitionResult,
} from '../services/ocsrService';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

function computeOcsrViewBox(graph: { atoms: Array<{ pos_2d: [number, number] }> }): string {
  if (!graph.atoms || graph.atoms.length === 0) return '0 0 220 150';
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const a of graph.atoms) {
    const [x, y] = a.pos_2d;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const pad = 42;
  const w = Math.max(160, maxX - minX + pad * 2);
  const h = Math.max(120, maxY - minY + pad * 2);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
}

export const OcsrModal: React.FC = () => {
  const setShowOcsrModal = useWorkspaceStore((s) => s.setShowOcsrModal);
  const aiConfig = useWorkspaceStore((s) => s.aiConfig);
  const importGraphAsNewNode = useWorkspaceStore((s) => s.importGraphAsNewNode);
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OcsrRecognitionResult | null>(null);
  const [editableSmiles, setEditableSmiles] = useState('');
  const [engineMode, setEngineMode] = useState<OcsrEngineMode>('decimer');

  const loadFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('请选择 PNG / JPG / WebP 格式的化学结构图片');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageUrl(reader.result);
        setFileName(file.name || '剪贴板截图.png');
        setResult(null);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  // 支持直接 Ctrl+V 粘贴截图
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            e.preventDefault();
            loadFile(f);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const handleRecognize = async () => {
    if (!imageUrl) return;
    setBusy(true);
    setError(null);
    try {
      let res: OcsrRecognitionResult;
      if (engineMode === 'decimer') {
        res = await recognizeWithPublicDecimer(imageUrl);
      } else {
        if (!aiConfig || !aiConfig.baseUrl || !aiConfig.model) {
          throw new Error('请先在右侧「AI 助手」中配置支持视觉的多模态模型，或切换为「免费 DECIMER」。');
        }
        res = await recognizeStructureFromImage(imageUrl, {
          baseUrl: aiConfig.baseUrl,
          apiKey: aiConfig.apiKey,
          model: aiConfig.model,
        });
      }
      setResult(res);
      setEditableSmiles(res.smiles);
    } catch (e) {
      setError(e instanceof Error ? e.message : '识别失败');
    } finally {
      setBusy(false);
    }
  };

  const handleInsert = async () => {
    if (!result) return;
    const trimmed = editableSmiles.trim();
    if (trimmed && trimmed !== result.smiles) {
      await insertTemplateSmiles(result.nameZh, trimmed, `图片识别 (${result.engine})`);
    } else {
      await importGraphAsNewNode(
        result.nameZh,
        result.graph,
        `${result.annotation.summaryLine}\n来源：${result.engine}`
      );
    }
    setShowOcsrModal(false);
  };

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 cb-text-accent" />
            <span className="font-semibold text-sm text-slate-100">图片识别 (OCSR)</span>
            <span className="px-2 py-0.5 rounded cb-bg-accent-soft cb-text-accent font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
              Smart-PNG 离线 + 免费 DECIMER + OpenChemLib
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowOcsrModal(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 左侧：图片上传 / 拖放 / Ctrl+V 粘贴区 */}
          <div className="space-y-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) loadFile(f);
                e.target.value = '';
              }}
            />
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) loadFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="h-56 rounded-lg border-2 border-dashed border-slate-700 hover:cb-border-accent-soft bg-slate-950/70 flex flex-col items-center justify-center cursor-pointer overflow-hidden p-3 text-center transition-colors"
            >
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt="待识别化学结构"
                  className="max-h-full max-w-full object-contain rounded"
                />
              ) : (
                <div className="space-y-2 text-slate-400">
                  <Upload className="w-7 h-7 mx-auto cb-text-accent" />
                  <div className="text-slate-200 font-medium">点击上传、拖入图片或直接 Ctrl+V 粘贴截图</div>
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))]">支持论文截图、教材结构式、手绘清晰拍照（PNG / JPG / WebP）</div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
              <span className="truncate">{fileName || '未选择图片'}</span>
              <div className="inline-flex border border-slate-700 shrink-0">
                <button
                  type="button"
                  onClick={() => setEngineMode('decimer')}
                  className={`px-2 py-0.5 ${engineMode === 'decimer' ? 'cb-pill-accent font-semibold' : 'text-slate-400 hover:text-slate-200'}`}
                  title="默认免配置：优先离线还原 Smart-PNG，否则调用耶拿大学免费公开 DECIMER 深度学习服务"
                >
                  免费 DECIMER
                </button>
                <button
                  type="button"
                  onClick={() => setEngineMode('vision_ai')}
                  className={`px-2 py-0.5 ${engineMode === 'vision_ai' ? 'cb-pill-accent font-semibold' : 'text-slate-400 hover:text-slate-200'}`}
                  title="使用右侧「AI 助手」已配置的视觉大模型"
                >
                  自定义 AI
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={!imageUrl || busy}
              onClick={() => void handleRecognize()}
              className="cb-btn-primary w-full py-2 rounded-md disabled:opacity-40 font-semibold inline-flex items-center justify-center gap-1.5"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {busy ? '正在识别并经 OpenChemLib 校验…' : '开始识别转换为 2D 结构'}
            </button>
          </div>

          {/* 右侧：确定性校验后的 2D 预览与一键插入 */}
          <div className="space-y-2.5 flex flex-col">
            <div className="h-56 rounded-lg border border-slate-800 bg-slate-950/80 flex items-center justify-center overflow-hidden p-2">
              {result ? (() => {
                const ocsrVb = computeOcsrViewBox(result.graph);
                return (
                  <div className="w-full h-full flex items-center justify-center">
                    <svg
                      viewBox={ocsrVb}
                      preserveAspectRatio="xMidYMid meet"
                      className="w-full h-full"
                      role="img"
                      aria-label="OCSR 识别 2D 结构预览"
                    >
                      <MoleculeSvg
                        graph={result.graph}
                        renderScale={computeViewBoxRenderScale(ocsrVb, 280, 180)}
                        forceExpandSuperatoms
                        showLonePairs={false}
                        interactive={false}
                      />
                    </svg>
                  </div>
                );
              })() : (
                <div className="text-center text-slate-400 px-4">
                  识别后的 2D 可编辑结构式将在此实时预览，并通过 OpenChemLib 校验价键合法性。
                </div>
              )}
            </div>

            {error && (
              <div className="p-2.5 rounded-lg cb-bg-danger-soft border cb-border-danger-soft cb-text-danger flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 cb-text-danger" />
                <span className="leading-relaxed">{error}</span>
              </div>
            )}

            {result && (
              <div className="p-2.5 rounded-lg bg-slate-950/80 border cb-border-success-soft space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold cb-text-success">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {result.nameZh}
                  </span>
                  <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                    {result.annotation.formula} · MW {result.annotation.molWeight.toFixed(2)}
                  </span>
                </div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono cb-text-accent">
                  精确质量：{result.annotation.exactMass.toFixed(4)} · 简式：{result.annotation.condensedFormula}
                </div>
                <input
                  value={editableSmiles}
                  onChange={(e) => setEditableSmiles(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
                  title="可在插入画布前手动微调 SMILES"
                />
                {result.notes && (
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">{result.notes}</div>
                )}
                <button
                  type="button"
                  onClick={() => void handleInsert()}
                  className="cb-btn-primary w-full py-1.5 rounded-md font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  确认并插入画布
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
