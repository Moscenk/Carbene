import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Copy,
  Download,
  FileCode2,
  Image as ImageIcon,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  copyPngToClipboard,
  copyTextToClipboard,
  exportGraphAcsSvg,
  exportGraphChemfig,
  saveSmartPngFile,
  saveTextFile,
} from '../kernel/kernelBridge';
import {
  exportPublicationSchemeSvg,
  generateExperimentalProcedure,
  type JournalStylePreset,
} from '../services/publicationExport';
import {
  generateElnMarkdown,
  generateElnPrintableHtml,
  generateElnStoichCsv,
} from '../services/elnExport';
import { generateMultistepElnMarkdown } from '../kernel/dagAndExport';
import { exportCanvasToCdxml } from '../services/cdxmlCodec';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

async function svgToPngDataUrl(svgString: string, scale = 3, transparent = false): Promise<string> {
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
        if (!transparent) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
        }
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

export const ExportEnginesModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showExportModal);
  const setOpen = useWorkspaceStore((s) => s.setShowExportModal);
  const tab = useWorkspaceStore((s) => s.exportModalTab);
  const setTab = useWorkspaceStore((s) => s.setExportModalTab);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const exportAppConfig = useWorkspaceStore((s) => s.exportAppConfig);
  const importAppConfig = useWorkspaceStore((s) => s.importAppConfig);
  const exportWorkspaceDocument = useWorkspaceStore((s) => s.exportWorkspaceDocument);

  const defaultJournalPreset = useWorkspaceStore((s) => s.defaultJournalPreset);
  const defaultExportDpi = useWorkspaceStore((s) => s.defaultExportDpi);
  const defaultExportBg = useWorkspaceStore((s) => s.defaultExportBg);

  const [journalPreset, setJournalPreset] = useState<JournalStylePreset>(defaultJournalPreset);
  const [pubMonochrome, setPubMonochrome] = useState(false);
  const [pubShowConditions, setPubShowConditions] = useState(true);
  const [pubShowYields, setPubShowYields] = useState(true);
  const [pubShowFormulas, setPubShowFormulas] = useState(true);
  const [pubShowTitle, setPubShowTitle] = useState(true);
  const [pubStrokeWidth, setPubStrokeWidth] = useState<number>(1.8);
  const [pngTransparent, setPngTransparent] = useState(defaultExportBg === 'transparent');
  const exportScale = defaultExportDpi === 600 ? 6 : defaultExportDpi === 150 ? 1.5 : 3;

  useEffect(() => {
    if (!open) return;
    setJournalPreset(defaultJournalPreset);
    setPngTransparent(defaultExportBg === 'transparent');
  }, [open, defaultJournalPreset, defaultExportBg]);
  const [sopLang, setSopLang] = useState<'en-si' | 'zh-sop'>('en-si');
  const [svgPreview, setSvgPreview] = useState('');
  const [chemfig, setChemfig] = useState('');
  const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const schemeSvg = useMemo(() => {
    if (!open || tab !== 'publication') return '';
    return exportPublicationSchemeSvg(doc, journalPreset, {
      monochrome: pubMonochrome,
      showConditions: pubShowConditions,
      showYields: pubShowYields,
      showFormulas: pubShowFormulas,
      showTitle: pubShowTitle,
      bondStrokeWidth: pubStrokeWidth,
    });
  }, [
    open,
    tab,
    doc,
    journalPreset,
    pubMonochrome,
    pubShowConditions,
    pubShowYields,
    pubShowFormulas,
    pubShowTitle,
    pubStrokeWidth,
  ]);

  const sopText = useMemo(() => {
    if (!open || tab !== 'publication') return '';
    return generateExperimentalProcedure(doc, sopLang);
  }, [open, tab, doc, sopLang]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open || !activeNode) return;
    let cancelled = false;
    void (async () => {
      const [svg, tex] = await Promise.all([
        exportGraphAcsSvg(activeNode.graph),
        exportGraphChemfig(activeNode.graph),
      ]);
      if (!cancelled) {
        setSvgPreview(svg);
        setChemfig(tex);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, activeNode]);

  if (!open) return null;

  const flash = (msg: string) => {
    setNotice({ text: msg, kind: 'ok' });
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, 2400);
  };

  const handleCopyPng = async () => {
    if (!svgPreview) return;
    try {
      const png = await svgToPngDataUrl(svgPreview, exportScale, pngTransparent);
      await copyPngToClipboard(png);
      flash(pngTransparent ? '已复制透明底 PNG' : '已复制 PNG 到剪贴板');
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : '写入剪贴板失败', kind: 'error' });
    }
  };

  const handleSaveSmartPng = async () => {
    if (!svgPreview || !activeNode) return;
    const png = await svgToPngDataUrl(svgPreview, exportScale, pngTransparent);
    const safeName = activeNode.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'molecule';
    await saveSmartPngFile(`${safeName}_smart.png`, png, JSON.stringify(activeNode.graph));
    flash('已导出 Smart-PNG');
  };

  const handleSaveSmartSvg = async () => {
    if (!svgPreview || !activeNode) return;
    const safeName = activeNode.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'molecule';
    await saveTextFile(`${safeName}_acs_smart.svg`, 'Smart-SVG 矢量图', ['svg'], svgPreview);
    flash('已导出 ACS 规范 Smart-SVG');
  };

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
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
                  ? 'cb-pill-accent'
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
                  ? 'cb-pill-success'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              期刊反应式 / SI & SOP
            </button>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          {notice && (
            <div
              className={`px-3 py-2 rounded-md border flex items-start gap-1.5 ${
                notice.kind === 'error' ? 'cb-pill-danger' : 'cb-pill-success'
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

          {tab === 'publication' ? (
              <div className="space-y-4 select-text">
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-slate-200">全画布多步反应式出版级矢量图</span>
                    <div className="flex items-center gap-1 flex-wrap">
                      {(['acs', 'rsc', 'nature', 'angewandte'] as const).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setJournalPreset(preset)}
                          className={`px-2 py-0.5 rounded uppercase text-[calc(0.6875rem*var(--cb-text-scale))] font-mono border ${
                            journalPreset === preset
                              ? 'cb-pill-accent'
                              : 'cb-btn-secondary'
                          }`}
                        >
                          {preset === 'angewandte' ? 'Angew.' : preset}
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
                        className="cb-pill-success ml-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded"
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
                        className="cb-pill-accent inline-flex items-center gap-1 px-2.5 py-0.5 rounded"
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
                        className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-0.5 rounded"
                      >
                        <Copy className="w-3 h-3" />
                        复制 CDXML
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-800/80 text-[calc(0.6875rem*var(--cb-text-scale))]">
                    <span className="text-slate-400">排版精细控制：</span>
                    <button
                      type="button"
                      onClick={() => setPubMonochrome((v) => !v)}
                      className={`px-2 py-0.5 rounded border ${pubMonochrome ? 'cb-pill-accent' : 'cb-btn-secondary'}`}
                    >
                      {pubMonochrome ? '✓ 纯黑白印刷' : '纯黑白印刷'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPubShowConditions((v) => !v)}
                      className={`px-2 py-0.5 rounded border ${pubShowConditions ? 'cb-pill-accent' : 'cb-btn-secondary'}`}
                    >
                      {pubShowConditions ? '✓ 条件标注' : '条件标注'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPubShowYields((v) => !v)}
                      className={`px-2 py-0.5 rounded border ${pubShowYields ? 'cb-pill-accent' : 'cb-btn-secondary'}`}
                    >
                      {pubShowYields ? '✓ 收率' : '收率'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPubShowFormulas((v) => !v)}
                      className={`px-2 py-0.5 rounded border ${pubShowFormulas ? 'cb-pill-accent' : 'cb-btn-secondary'}`}
                    >
                      {pubShowFormulas ? '✓ 分子式/MW' : '分子式/MW'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPubShowTitle((v) => !v)}
                      className={`px-2 py-0.5 rounded border ${pubShowTitle ? 'cb-pill-accent' : 'cb-btn-secondary'}`}
                    >
                      {pubShowTitle ? '✓ 标题' : '标题'}
                    </button>
                    <span className="text-slate-400 ml-1">线宽：</span>
                    {[1.4, 1.8, 2.2].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setPubStrokeWidth(w)}
                        className={`px-1.5 py-0.5 rounded font-mono border ${
                          pubStrokeWidth === w ? 'cb-pill-accent' : 'cb-btn-secondary'
                        }`}
                      >
                        {w.toFixed(1)}
                      </button>
                    ))}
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
                        className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
                          sopLang === 'en-si' ? 'cb-pill-accent' : 'cb-btn-secondary'
                        }`}
                      >
                        English SI (JACS)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSopLang('zh-sop')}
                        className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
                          sopLang === 'zh-sop' ? 'cb-pill-accent' : 'cb-btn-secondary'
                        }`}
                      >
                        中文实验室 SOP
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void copyTextToClipboard(sopText).then(() => flash('已复制实验规程到剪贴板'))
                        }
                        className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 rounded"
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
                        className="cb-pill-accent inline-flex items-center gap-1 px-2 py-0.5 rounded"
                      >
                        <Download className="w-3 h-3" />
                        导出 .md
                      </button>
                    </div>
                  </div>
                  <pre className="p-2.5 rounded bg-slate-900 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-slate-200 whitespace-pre-wrap max-h-56 overflow-y-auto">
                    {sopText}
                  </pre>
                </div>

                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <div className="font-semibold text-slate-200">
                        ELN 电子实验记录单（含液体体积 mL/μL、密度与 GHS 安全表）
                      </div>
                      <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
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
                      className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded"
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
                      className="cb-pill-accent inline-flex items-center gap-1 px-2.5 py-1 rounded"
                    >
                      <Download className="w-3 h-3" />
                      导出 .md
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void saveTextFile(
                          'carbene_multistep_eln.md',
                          '多步连续 ELN 实验单 (.md)',
                          ['md'],
                          generateMultistepElnMarkdown(doc)
                        ).then(() => flash('已导出多步连续级联 ELN 实验单 (.md)'))
                      }
                      className="cb-pill-accent inline-flex items-center gap-1 px-2.5 py-1 rounded"
                      title="按上游收率自动折算下游每步摩尔数、限量试剂投料量与总溶剂预算"
                    >
                      <Download className="w-3 h-3" />
                      多步级联 ELN (.md)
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
                      className="cb-pill-success inline-flex items-center gap-1 px-2.5 py-1 rounded font-medium"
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
                      className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded"
                    >
                      <Download className="w-3 h-3" />
                      导出 Excel (.csv)
                    </button>
                  </div>
                </div>
              </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyPng()}
                  className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  复制高 DPI PNG（贴入 Word/PPT）
                </button>
                <button
                  type="button"
                  onClick={() => setPngTransparent((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md font-medium border ${
                    pngTransparent ? 'cb-pill-accent' : 'cb-btn-secondary'
                  }`}
                  title="切换 3x PNG 复制与 Smart-PNG 导出的透明背景"
                >
                  {pngTransparent ? '✓ 透明背景' : '透明背景'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    svgPreview
                      ? void copyTextToClipboard(svgPreview).then(() =>
                          flash('已复制 ACS 规范矢量 SVG 到系统剪贴板')
                        )
                      : undefined
                  }
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium"
                >
                  <Copy className="w-3.5 h-3.5 cb-text-success" />
                  复制 SVG
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void copyTextToClipboard(exportCanvasToCdxml(doc)).then(() =>
                      flash('已复制 ChemDraw CDXML 到系统剪贴板，可直接 Ctrl+V 粘贴至 ChemDraw / KingDraw')
                    )
                  }
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium"
                >
                  <Copy className="w-3.5 h-3.5 cb-text-accent" />
                  复制 CDXML（贴入 ChemDraw）
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveSmartPng()}
                  className="cb-pill-success inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出 Smart-PNG（可拖回还原）
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveSmartSvg()}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md"
                >
                  <Download className="w-3.5 h-3.5" />
                  保存 Smart-SVG
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void exportWorkspaceDocument().then(() => flash('已保存 Carbene 工程文件 (.r2c)'))}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium"
                >
                  <Download className="w-3.5 h-3.5 cb-text-success" />
                  保存 Carbene 工程文件 (.r2c)
                </button>
                <button
                  type="button"
                  onClick={() => void exportAppConfig().then(() => flash('已导出软件配置 carbene-config.json'))}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md"
                >
                  <Download className="w-3.5 h-3.5 cb-text-accent" />
                  导出软件配置 (.json)
                </button>
                <button
                  type="button"
                  onClick={() => void importAppConfig().then(() => flash('已导入软件配置'))}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md"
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
                    <FileCode2 className="w-3.5 h-3.5 cb-text-warn" />
                    LaTeX \chemfig 代码（纯离线生成）
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(chemfig);
                      flash('已复制 LaTeX \\chemfig 代码');
                    }}
                    className="inline-flex items-center gap-1 cb-text-accent hover:cb-text-accent"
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
          )}
        </div>
      </div>
    </div>
  );
};
