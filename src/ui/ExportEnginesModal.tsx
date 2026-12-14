import React, { useEffect, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Image as ImageIcon,
  RefreshCw,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  copyPngToClipboard,
  copyTextToClipboard,
  exportGraphAcsSvg,
  exportGraphChemfig,
  isTauriRuntime,
  saveSmartPngFile,
  saveTextFile,
} from '../kernel/kernelBridge';
import { exportPublicationSchemeSvg, generateExperimentalProcedure, type JournalStylePreset } from '../kernel/publicationExport';
import {
  generateElnMarkdown,
  generateElnPrintableHtml,
  generateElnStoichCsv,
} from '../kernel/elnExport';
import { exportCanvasToCdxml } from '../kernel/cdxmlCodec';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

async function svgToPngDataUrl(svgString: string, scale = 3): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const w = (img.width || 480) * scale;
        const h = (img.height || 320) * scale;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建 2D Canvas');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('SVG 光栅化失败'));
    };
    img.src = url;
  });
}


/** 下载进度条：下载中显示百分比与已下载体积，解压中显示阶段文案 */
function DownloadProgressBar({
  progress,
}: {
  progress?: { downloaded: number; total: number; phase: string };
}) {
  if (!progress) return null;
  if (progress.phase === 'done') return null;
  const { downloaded, total, phase } = progress;
  const pct = total > 0 ? Math.min(100, (downloaded / total) * 100) : null;
  const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
  return (
    <div className="w-full space-y-1">
      <div className="flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
        <span>
          {phase === 'extracting'
            ? '正在解压…'
            : pct === null
              ? `已下载 ${mb(downloaded)} MB`
              : `已下载 ${mb(downloaded)} / ${mb(total)} MB`}
        </span>
        {pct !== null && phase === 'downloading' && <span>{pct.toFixed(0)}%</span>}
      </div>
      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${
            phase === 'extracting' ? 'bg-amber-500 animate-pulse' : 'bg-sky-500'
          }`}
          style={{ width: phase === 'extracting' ? '100%' : `${pct ?? 5}%` }}
        />
      </div>
    </div>
  );
}

export const ExportEnginesModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showExportModal);
  const setOpen = useWorkspaceStore((s) => s.setShowExportModal);
  const tab = useWorkspaceStore((s) => s.exportModalTab);
  const setTab = useWorkspaceStore((s) => s.setExportModalTab);
  const reactionModelEnabled = useWorkspaceStore((s) => s.reactionModelEnabled);
  const setReactionModelEnabled = useWorkspaceStore((s) => s.setReactionModelEnabled);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const refreshReactionModelStatus = useWorkspaceStore((s) => s.refreshReactionModelStatus);
  const downloadOfflineReactionModel = useWorkspaceStore((s) => s.downloadOfflineReactionModel);
  const exportReactionModelOnnx = useWorkspaceStore((s) => s.exportReactionModelOnnx);
  const downloadInt8Model = useWorkspaceStore((s) => s.downloadInt8Model);
  const [isExportingOnnx, setIsExportingOnnx] = React.useState(false);
  const [isDownloadingInt8, setIsDownloadingInt8] = React.useState(false);
  const [showExperimental, setShowExperimental] = React.useState(false);
  const installOfflineReactionDeps = useWorkspaceStore((s) => s.installOfflineReactionDeps);
  const isDownloadingModel = useWorkspaceStore((s) => s.isDownloadingModel);
  const isInstallingReactionDeps = useWorkspaceStore((s) => s.isInstallingReactionDeps);
  const pythonCustomPath = useWorkspaceStore((s) => s.pythonCustomPath);
  const setPythonCustomPath = useWorkspaceStore((s) => s.setPythonCustomPath);
  const reactionModelDir = useWorkspaceStore((s) => s.reactionModelDir);
  const setReactionModelDir = useWorkspaceStore((s) => s.setReactionModelDir);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const xtbCustomPath = useWorkspaceStore((s) => s.xtbCustomPath);
  const obabelCustomPath = useWorkspaceStore((s) => s.obabelCustomPath);
  const setXtbCustomPath = useWorkspaceStore((s) => s.setXtbCustomPath);
  const setObabelCustomPath = useWorkspaceStore((s) => s.setObabelCustomPath);
  const refreshCapabilities = useWorkspaceStore((s) => s.refreshCapabilities);
  const downloadXtbEngine = useWorkspaceStore((s) => s.downloadXtbEngine);
  const isDownloadingXtb = useWorkspaceStore((s) => s.isDownloadingXtb);
  const downloadProgress = useWorkspaceStore((s) => s.downloadProgress);
  const portableInfo = useWorkspaceStore((s) => s.portableInfo);
  const activatePortableMode = useWorkspaceStore((s) => s.activatePortableMode);
  const exportAppConfig = useWorkspaceStore((s) => s.exportAppConfig);
  const importAppConfig = useWorkspaceStore((s) => s.importAppConfig);
  const exportWorkspaceDocument = useWorkspaceStore((s) => s.exportWorkspaceDocument);

  const [journalPreset, setJournalPreset] = useState<JournalStylePreset>('acs');
  const [sopLang, setSopLang] = useState<'en-si' | 'zh-sop'>('en-si');
  const isDesktop = isTauriRuntime();
  const [svgPreview, setSvgPreview] = useState('');
  const [chemfig, setChemfig] = useState('');
  const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);
  const [xtbMirror, setXtbMirror] = useState('');
  const [hfMirror, setHfMirror] = useState('');
  const [pipMirror, setPipMirror] = useState('');

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  useEffect(() => {
    if (!open) return;
    void refreshCapabilities();
    void refreshReactionModelStatus();
    if (!activeNode) return;
    void (async () => {
      const [svg, tex] = await Promise.all([
        exportGraphAcsSvg(activeNode.graph),
        exportGraphChemfig(activeNode.graph),
      ]);
      setSvgPreview(svg);
      setChemfig(tex);
    })();
  }, [open, activeNode, refreshCapabilities, refreshReactionModelStatus]);

  if (!open) return null;

  const flash = (msg: string) => {
    setNotice({ text: msg, kind: 'ok' });
    window.setTimeout(() => setNotice(null), 2400);
  };
  // 错误需要用户读完：不自动清除，直到下一次操作
  const flashError = (msg: string) => setNotice({ text: msg, kind: 'error' });

  const handleCopyPng = async () => {
    if (!svgPreview) return;
    try {
      const png = await svgToPngDataUrl(svgPreview, 3);
      await copyPngToClipboard(png);
      flash('已写入 3x 高 DPI PNG 到系统剪贴板，可直接 Ctrl+V 粘贴至 Word / PPT / Typora');
    } catch (e) {
      flash(e instanceof Error ? e.message : '写入剪贴板失败');
    }
  };

  const handleSaveSmartPng = async () => {
    if (!svgPreview || !activeNode) return;
    const png = await svgToPngDataUrl(svgPreview, 3);
    const safeName = activeNode.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'molecule';
    await saveSmartPngFile(`${safeName}_smart.png`, png, JSON.stringify(activeNode.graph));
    flash('已导出 Smart-PNG（内嵌 CarbeneGraph 元数据，日后拖回画布即可 100% 还原编辑）');
  };

  const handleSaveSmartSvg = async () => {
    if (!svgPreview || !activeNode) return;
    const safeName = activeNode.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'molecule';
    await saveTextFile(`${safeName}_acs_smart.svg`, 'Smart-SVG 矢量图', ['svg'], svgPreview);
    flash('已导出 ACS 规范 Smart-SVG');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-4"
      onMouseDown={() => setOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl text-slate-100 overflow-hidden flex flex-col max-h-[86vh]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('export')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === 'export'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              ACS / Smart-PNG / LaTeX 导出
            </button>
            <button
              type="button"
              onClick={() => setTab('publication')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === 'publication'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              期刊反应式 / SI & SOP
            </button>
            {isDesktop && (
              <button
                type="button"
                onClick={() => setTab('engines')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
                  tab === 'engines'
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                本地计算引擎
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          {notice && (
            <div
              className={`px-3 py-2 rounded-md border flex items-start gap-1.5 ${
                notice.kind === 'error'
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              }`}
            >
              {notice.kind === 'error' ? (
                <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : (
                <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              )}
              <span className="flex-1 break-words">{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="shrink-0 opacity-70 hover:opacity-100"
                title="关闭"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {tab === 'publication' ? (() => {
            const schemeSvg = exportPublicationSchemeSvg(doc, journalPreset);
            const sopText = generateExperimentalProcedure(doc, sopLang);
            return (
              <div className="space-y-4 select-text">
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-slate-200">全画布多步反应式出版级矢量图</span>
                    <div className="flex items-center gap-1">
                      {(['acs', 'rsc', 'nature'] as const).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setJournalPreset(preset)}
                          className={`px-2 py-0.5 rounded uppercase text-[11px] font-mono border ${
                            journalPreset === preset
                              ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                              : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          void saveTextFile(
                            `carbene_scheme_${journalPreset}.svg`,
                            '出版级反应式 SVG',
                            ['svg'],
                            schemeSvg
                          ).then(() => flash(`已导出 ${journalPreset.toUpperCase()} 规范全画布矢量反应式`))
                        }
                        className="ml-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40"
                      >
                        <Download className="w-3 h-3" />
                        导出反应式 SVG
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void saveTextFile(
                            `carbene_scheme.cdxml`,
                            'ChemDraw XML (.cdxml)',
                            ['cdxml'],
                            exportCanvasToCdxml(doc)
                          ).then(() => flash('已导出 ChemDraw 标准 .cdxml 文件（兼容 ChemDraw / KingDraw / Ketcher）'))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40"
                      >
                        <Download className="w-3 h-3" />
                        导出 ChemDraw (.cdxml)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void copyTextToClipboard(exportCanvasToCdxml(doc)).then(() =>
                            flash('已复制 ChemDraw CDXML 到系统剪贴板，可直接 Ctrl+V 粘贴至 ChemDraw / KingDraw')
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      >
                        <Copy className="w-3 h-3" />
                        复制 CDXML
                      </button>
                    </div>
                  </div>
                  <div
                    className="rounded bg-white p-2 max-h-48 overflow-auto flex items-center justify-center"
                    dangerouslySetInnerHTML={{ __html: schemeSvg }}
                  />
                </div>

                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-slate-200">一键生成论文 SI 实验部分 / 中文实验室 SOP</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSopLang('en-si')}
                        className={`px-2 py-0.5 rounded text-[11px] border ${
                          sopLang === 'en-si'
                            ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        English SI (JACS)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSopLang('zh-sop')}
                        className={`px-2 py-0.5 rounded text-[11px] border ${
                          sopLang === 'zh-sop'
                            ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        中文实验室 SOP
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void copyTextToClipboard(sopText).then(() => flash('已复制实验规程到剪贴板'))
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      >
                        <Copy className="w-3 h-3" />
                        复制
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void saveTextFile(
                            sopLang === 'en-si' ? 'supporting_information.md' : 'lab_sop.md',
                            'Markdown 实验规程',
                            ['md'],
                            sopText
                          ).then(() => flash('已导出 Markdown 实验规程'))
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40"
                      >
                        <Download className="w-3 h-3" />
                        导出 .md
                      </button>
                    </div>
                  </div>
                  <pre className="p-2.5 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-200 whitespace-pre-wrap max-h-56 overflow-y-auto">
                    {sopText}
                  </pre>
                </div>

                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <div className="font-semibold text-slate-200">
                        ELN 电子实验记录单（含液体体积 mL/μL、密度与 GHS 安全表）
                      </div>
                      <div className="text-[11px] text-slate-400">
                        自动按化学计量质量与内置物质密度换算液体取用量，并汇总同锅禁忌与 GHS 安全提示。
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void copyTextToClipboard(generateElnMarkdown(doc)).then(() =>
                          flash('已复制 ELN Markdown 实验记录单')
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                    >
                      <Copy className="w-3 h-3" />
                      复制 Markdown
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void saveTextFile(
                          'carbene_eln_report.md',
                          'ELN 实验记录单 (.md)',
                          ['md'],
                          generateElnMarkdown(doc)
                        ).then(() => flash('已导出 ELN 实验记录单 (.md)'))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40"
                    >
                      <Download className="w-3 h-3" />
                      导出 .md
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void saveTextFile(
                          'carbene_eln_printable.html',
                          '可打印实验报告 (.html)',
                          ['html'],
                          generateElnPrintableHtml(doc)
                        ).then(() => flash('已导出打印版 ELN 实验单（浏览器打开即可打印/另存为 PDF）'))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 font-medium"
                    >
                      <Download className="w-3 h-3" />
                      导出打印版 HTML/PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void saveTextFile(
                          'carbene_stoichiometry.csv',
                          'Excel 投料表 (.csv)',
                          ['csv'],
                          generateElnStoichCsv(doc)
                        ).then(() => flash('已导出 Excel 兼容投料表 (.csv)'))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                    >
                      <Download className="w-3 h-3" />
                      导出 Excel (.csv)
                    </button>
                  </div>
                </div>
              </div>
            );
          })() : tab === 'export' ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyPng()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 font-medium"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  复制高 DPI PNG（贴入 Word/PPT）
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void copyTextToClipboard(exportCanvasToCdxml(doc)).then(() =>
                      flash('已复制 ChemDraw CDXML 到系统剪贴板，可直接 Ctrl+V 粘贴至 ChemDraw / KingDraw')
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium"
                >
                  <Copy className="w-3.5 h-3.5 text-sky-400" />
                  复制 CDXML（贴入 ChemDraw）
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveSmartPng()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出 Smart-PNG（可拖回还原）
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveSmartSvg()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  保存 Smart-SVG
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void exportWorkspaceDocument().then(() => flash('已导出完整工作文档 (.chemdoc)'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  导出完整工作文档 (.chemdoc)
                </button>
                <button
                  type="button"
                  onClick={() => void exportAppConfig().then(() => flash('已导出软件配置 carbene-config.json'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                >
                  <Download className="w-3.5 h-3.5 text-sky-400" />
                  导出软件配置 (.json)
                </button>
                <button
                  type="button"
                  onClick={() => void importAppConfig().then(() => flash('已导入软件配置'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                >
                  导入软件配置 (.json)
                </button>
              </div>

              {svgPreview && (
                <div
                  className="rounded-lg bg-white p-3 flex items-center justify-center max-h-56 overflow-hidden border border-slate-700"
                  dangerouslySetInnerHTML={{ __html: svgPreview }}
                />
              )}

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-200 flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 text-amber-400" />
                    LaTeX \chemfig 代码（纯离线生成）
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(chemfig);
                      flash('已复制 LaTeX \\chemfig 代码');
                    }}
                    className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                  >
                    <Copy className="w-3 h-3" />
                    复制
                  </button>
                </div>
                <pre className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 whitespace-pre-wrap break-all bg-slate-900 p-2.5 rounded border border-slate-800 max-h-28 overflow-y-auto">
                  {chemfig}
                </pre>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-300">内置化学内核 (Rust)</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[calc(0.6875rem*var(--cb-text-scale))]">
                    已内置
                  </span>
                </div>
                <p className="text-slate-400">
                  弯箭头推演、投料收率计算、电荷分析、Mol/SDF 解析与 Smart-PNG 导出。
                </p>
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sky-300">GFN2-xTB 量化引擎</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                      capabilities?.xtb.available
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {capabilities?.xtb.available ? '已就绪' : '待放置二进制'}
                  </span>
                </div>
                <p className="text-slate-400">{capabilities?.xtb.message}</p>
                <input
                  type="text"
                  value={xtbCustomPath}
                  onChange={(e) => setXtbCustomPath(e.target.value)}
                  placeholder="可选：手动指定本机 xtb.exe 路径（留空则自动搜索随包 binaries/ 与 PATH）"
                  className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                />
                {isDesktop && !capabilities?.xtb.available && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={xtbMirror}
                      onChange={(e) => setXtbMirror(e.target.value)}
                      placeholder="可选 GitHub 镜像前缀（如 https://ghfast.top，留空直连）"
                      className="flex-1 min-w-[180px] px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                    <button
                      type="button"
                      disabled={isDownloadingXtb}
                      onClick={() => {
                        setNotice(null);
                        void downloadXtbEngine(xtbMirror.trim() || undefined)
                          .then(() => flash('GFN2-xTB 已下载并安装到 data/binaries/xtb/'))
                          .catch((err: unknown) => flashError(err instanceof Error ? err.message : String(err)));
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                    >
                      {isDownloadingXtb ? '正在下载解压 xTB…' : '一键下载安装 GFN2-xTB (v6.8.0)'}
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                {(() => {
                  // ONNX INT8 路径只依赖 onnxruntime：模型已下载 + python 可用 + onnxReady 即视为就绪，
                  // 不能再要求 depsOk（那是 torch/transformers 的 PyTorch 路径）。
                  const reactionReady = Boolean(
                    reactionModelStatus?.installed &&
                      reactionModelStatus?.pythonAvailable &&
                      reactionModelStatus?.scriptFound &&
                      (reactionModelStatus?.depsOk || reactionModelStatus?.onnxReady)
                  );
                  return (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-300">ReactionT5v2-forward 离线反应预测（MIT）</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setReactionModelEnabled(!reactionModelEnabled)}
                          className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
                            reactionModelEnabled
                              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                              : 'bg-slate-800 border-slate-700 text-slate-400'
                          }`}
                        >
                          {reactionModelEnabled ? '已启用' : '已关闭'}
                        </button>
                        <span
                          className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                            reactionReady
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {reactionReady
                            ? '已就绪'
                            : reactionModelStatus?.installed
                              ? '环境待补齐'
                              : '待安装'}
                        </span>
                      </div>
                    </div>
                  );
                })()}
                <p className="text-slate-400">{reactionModelStatus?.message ?? '正在检测 Python 与模型状态…'}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={pythonCustomPath}
                    onChange={(e) => setPythonCustomPath(e.target.value)}
                    placeholder="可选：自定义 Python 路径（留空自动探测）"
                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  />
                  <input
                    type="text"
                    value={reactionModelDir}
                    onChange={(e) => setReactionModelDir(e.target.value)}
                    placeholder="可选：自定义模型目录（留空使用 data/models/）"
                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  />
                </div>
                {isDesktop && reactionModelStatus?.pythonAvailable && !reactionModelStatus?.depsOk && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={pipMirror}
                      onChange={(e) => setPipMirror(e.target.value)}
                      placeholder="可选 PyPI 镜像（如 https://pypi.tuna.tsinghua.edu.cn/simple）"
                      className="flex-1 min-w-[180px] px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                    <button
                      type="button"
                      disabled={isInstallingReactionDeps}
                      onClick={() => {
                        setNotice(null);
                        void installOfflineReactionDeps(pipMirror.trim() || undefined)
                          .then(() => flash('ReactionT5 Python 依赖安装完成'))
                          .catch((err: unknown) => flashError(err instanceof Error ? err.message : String(err)));
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                    >
                      {isInstallingReactionDeps ? '正在 pip 安装依赖…' : '一键安装 Python 依赖 (torch + transformers)'}
                    </button>
                  </div>
                )}
                {isDesktop && !reactionModelStatus?.installed && (
                  <div className="space-y-2 pt-1">
                    {/* 默认路径：预量化 INT8（192 MB，仅需 onnxruntime） */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isDownloadingInt8}
                        onClick={() => {
                          setNotice(null);
                          setIsDownloadingInt8(true);
                          void downloadInt8Model(hfMirror.trim() || undefined)
                            .then(() => flash('INT8 模型已就绪，可全程离线预测'))
                            .catch((err: unknown) =>
                              flashError(err instanceof Error ? err.message : String(err))
                            )
                            .finally(() => setIsDownloadingInt8(false));
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-600 hover:brightness-110 disabled:opacity-50 text-white font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                      >
                        {isDownloadingInt8
                          ? '正在下载 INT8 模型…'
                          : '一键下载 ReactionT5 INT8 模型（192 MB）'}
                      </button>
                      <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-emerald-400">
                        推荐 · 无需 PyTorch/CUDA
                      </span>
                    </div>
                    <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                      体积为 PyTorch 版（758 MB）的四分之一，推理快约 6 倍，Top-1 结果一致；
                      只需 onnxruntime（约 45 MB），解压即用。
                    </p>
                    {isDownloadingInt8 && (
                      <DownloadProgressBar progress={downloadProgress['t5-int8']} />
                    )}
                    <input
                      type="text"
                      value={hfMirror}
                      onChange={(e) => setHfMirror(e.target.value)}
                      placeholder="可选 GitHub 加速前缀（如 https://ghfast.top，留空直连）"
                      className="w-full px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />

                    {/* 实验性路径：PyTorch FP32 */}
                    <button
                      type="button"
                      onClick={() => setShowExperimental((v) => !v)}
                      className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 hover:text-slate-200 underline decoration-dotted"
                    >
                      {showExperimental ? '收起实验性选项' : '实验性：使用完整 PyTorch 权重（⟶）'}
                    </button>
                    {showExperimental && (
                      <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2">
                        <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-amber-300">
                          需要 758 MB 权重 + 约 1.7 GB 的 torch/transformers 依赖，推理慢约 6 倍。
                          <strong className="text-amber-300"> 对精度的提升非常有限</strong>
                          （六个测试反应 Top-1 与本页 INT8 版完全一致），
                          仅在你需要微调模型或排查 INT8 问题时使用。
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isDownloadingModel || !reactionModelStatus?.pythonAvailable || !reactionModelStatus?.depsOk}
                            onClick={() => {
                              setNotice(null);
                              void downloadOfflineReactionModel(hfMirror.trim() || undefined)
                                .then(() => flash('PyTorch 权重已下载并启用'))
                                .catch((err: unknown) => flashError(err instanceof Error ? err.message : String(err)));
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 disabled:opacity-50 font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                          >
                            {isDownloadingModel ? '正在下载…' : '下载 PyTorch 权重（758 MB）'}
                          </button>
                        </div>
                        {(!reactionModelStatus?.pythonAvailable || !reactionModelStatus?.depsOk) && (
                          <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                            该路径需要先安装 Python 依赖（见上方按钮）。
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-violet-300">OpenBabel 格式转换（可选）</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                      capabilities?.obabel.available
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {capabilities?.obabel.available ? '已就绪' : '按需扩展'}
                  </span>
                </div>
                <p className="text-slate-400">{capabilities?.obabel.message}</p>
                <input
                  type="text"
                  value={obabelCustomPath}
                  onChange={(e) => setObabelCustomPath(e.target.value)}
                  placeholder="可选：手动指定 obabel.exe 路径以支持 .cdx / .cif / .mol2"
                  className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                />
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-300">移动硬盘便携模式与配置迁移</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] ${
                      portableInfo?.isPortable
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {portableInfo?.isPortable ? '便携模式已生效' : '标准安装模式'}
                  </span>
                </div>
                <p className="text-slate-400">
                  在程序同级放置 <code className="text-slate-200">portable.flag</code> 或 <code className="text-slate-200">data/</code> 目录，即可将数据库、配置、WebView2 缓存与可选模型全部收拢到移动硬盘同级目录，插拔换电脑零污染运行。
                </p>
                {portableInfo && (
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-500 break-all">
                    当前数据目录：{portableInfo.dataDir}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {!portableInfo?.isPortable && (
                    <button
                      type="button"
                      onClick={() => void activatePortableMode().then(() => flash('已生成 portable.flag 与同级 data/ 目录，重启后生效'))}
                      className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium"
                    >
                      一键切换为便携模式
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void exportAppConfig().then(() => flash('已导出 carbene-config.json'))}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    导出配置 (.json)
                  </button>
                  <button
                    type="button"
                    onClick={() => void importAppConfig().then(() => flash('已导入配置'))}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    导入配置 (.json)
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">ONNX INT8 加速（可选）</span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 text-[calc(0.6875rem*var(--cb-text-scale))]">
                    {capabilities?.onnx.ready ? '已挂载模型' : '未导出'}
                  </span>
                </div>
                <p className="text-slate-400">{capabilities?.onnx.message}</p>
                <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                  把已下载的 ReactionT5 模型导出为 INT8 量化格式：体积 758 MB → 192 MB，
                  单次推理 1.9 s → 0.33 s，Top-1 结果与 FP32 一致。仅在本地 CPU 上运行，不需要 CUDA。
                </p>
                {isDesktop && reactionModelStatus?.installed && (
                  <button
                    type="button"
                    disabled={isExportingOnnx}
                    onClick={() => {
                      setNotice(null);
                      setIsExportingOnnx(true);
                      void exportReactionModelOnnx()
                        .then(() => flash('ONNX INT8 模型已导出，后续推理自动加速'))
                        .catch((err: unknown) =>
                          flashError(err instanceof Error ? err.message : String(err))
                        )
                        .finally(() => setIsExportingOnnx(false));
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-violet-700 hover:bg-violet-600 disabled:opacity-50 text-white font-medium text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    {isExportingOnnx ? '正在导出 INT8 模型…' : '一键导出 ONNX INT8 加速模型'}
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => void refreshCapabilities()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                重新探测本地计算引擎
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
