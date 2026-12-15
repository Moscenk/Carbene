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
import { MoleculeSvg } from '../editor2d/MoleculeSvg';
import {
  recognizeStructureFromImage,
  type OcsrRecognitionResult,
} from '../services/ocsrService';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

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
    if (!aiConfig || !aiConfig.baseUrl || !aiConfig.model) {
      setError('请先在右侧 AI Copilot 设置中配置支持视觉（Vision）的模型接口。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await recognizeStructureFromImage(imageUrl, {
        baseUrl: aiConfig.baseUrl,
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
      });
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
            <Camera className="w-4 h-4 text-sky-400" />
            <span className="font-semibold text-sm text-slate-100">图片识别转结构式 (OCSR)</span>
            <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
              视觉 AI + OpenChemLib 确定性校验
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
              className="h-56 rounded-lg border-2 border-dashed border-slate-700 hover:border-sky-500 bg-slate-950/70 flex flex-col items-center justify-center cursor-pointer overflow-hidden p-3 text-center transition-colors"
            >
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt="待识别化学结构"
                  className="max-h-full max-w-full object-contain rounded"
                />
              ) : (
                <div className="space-y-2 text-slate-400">
                  <Upload className="w-7 h-7 mx-auto text-sky-400" />
                  <div className="text-slate-200 font-medium">点击上传、拖入图片或直接 Ctrl+V 粘贴截图</div>
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))]">支持论文截图、教材结构式、手绘清晰拍照（PNG / JPG / WebP）</div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
              <span className="truncate">{fileName || '未选择图片'}</span>
              <span className="font-mono text-sky-300 shrink-0">
                模型：{aiConfig?.model || '未配置'}
              </span>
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
              {result ? (
                <div className="w-full h-full flex items-center justify-center">
                  <MoleculeSvg
                    graph={result.graph}
                    showLonePairs={false}
                    interactive={false}
                  />
                </div>
              ) : (
                <div className="text-center text-slate-400 px-4">
                  识别后的 2D 可编辑结构式将在此实时预览，并通过 OpenChemLib 校验价键合法性。
                </div>
              )}
            </div>

            {error && (
              <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span className="leading-relaxed">{error}</span>
              </div>
            )}

            {result && (
              <div className="p-2.5 rounded-lg bg-slate-950/80 border border-emerald-500/40 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {result.nameZh}
                  </span>
                  <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                    {result.annotation.formula} · MW {result.annotation.molWeight.toFixed(2)}
                  </span>
                </div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-sky-300">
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
