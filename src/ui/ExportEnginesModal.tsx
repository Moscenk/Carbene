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

export const ExportEnginesModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showExportModal);
  const setOpen = useWorkspaceStore((s) => s.setShowExportModal);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const xtbCustomPath = useWorkspaceStore((s) => s.xtbCustomPath);
  const obabelCustomPath = useWorkspaceStore((s) => s.obabelCustomPath);
  const setXtbCustomPath = useWorkspaceStore((s) => s.setXtbCustomPath);
  const setObabelCustomPath = useWorkspaceStore((s) => s.setObabelCustomPath);
  const refreshCapabilities = useWorkspaceStore((s) => s.refreshCapabilities);
  const portableInfo = useWorkspaceStore((s) => s.portableInfo);
  const activatePortableMode = useWorkspaceStore((s) => s.activatePortableMode);
  const exportAppConfig = useWorkspaceStore((s) => s.exportAppConfig);
  const importAppConfig = useWorkspaceStore((s) => s.importAppConfig);
  const exportWorkspaceDocument = useWorkspaceStore((s) => s.exportWorkspaceDocument);

  const [tab, setTab] = useState<'export' | 'engines'>('export');
  const [svgPreview, setSvgPreview] = useState('');
  const [chemfig, setChemfig] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  useEffect(() => {
    if (!open) return;
    void refreshCapabilities();
    if (!activeNode) return;
    void (async () => {
      const [svg, tex] = await Promise.all([
        exportGraphAcsSvg(activeNode.graph),
        exportGraphChemfig(activeNode.graph),
      ]);
      setSvgPreview(svg);
      setChemfig(tex);
    })();
  }, [open, activeNode, refreshCapabilities]);

  if (!open) return null;

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2400);
  };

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

  const handleExportChemdoc = async () => {
    await saveTextFile(
      `${doc.title.replace(/\s+/g, '_')}.chemdoc`,
      'Carbene 合成路线文档',
      ['chemdoc'],
      JSON.stringify(doc, null, 2)
    );
    flash('已导出完整 .chemdoc 合成路线项目文件');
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
              onClick={() => setTab('engines')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === 'engines'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              L1 / L2 / L3 统一计算引擎状态
            </button>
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
            <div className="px-3 py-2 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              {notice}
            </div>
          )}

          {tab === 'export' ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyPng()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-white font-medium"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  复制高 DPI PNG（贴入 Word/PPT）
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
                <button
                  type="button"
                  onClick={() => void handleExportChemdoc()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出 .chemdoc 整图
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
                <pre className="font-mono text-[11px] text-slate-300 whitespace-pre-wrap break-all bg-slate-900 p-2.5 rounded border border-slate-800 max-h-28 overflow-y-auto">
                  {chemfig}
                </pre>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-300">L1 纯 Rust chem-core 内核</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[11px]">
                    已内置 (&lt;1 ms)
                  </span>
                </div>
                <p className="text-slate-400">
                  BE 矩阵弯箭头求解器、多步合成 DAG 级联算料、Gasteiger 电荷、V2000/SDF 原生解析、Smart-PNG 元数据读写。
                </p>
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sky-300">L3 GFN2-xTB 半经验量化引擎</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] ${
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
                  className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[11px]"
                />
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-violet-300">L3 OpenBabel CLI 格式桥接（可选）</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] ${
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
                  className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[11px]"
                />
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-300">移动硬盘便携模式与配置迁移</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] ${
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
                  <div className="text-[10px] font-mono text-slate-500 break-all">
                    当前数据目录：{portableInfo.dataDir}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {!portableInfo?.isPortable && (
                    <button
                      type="button"
                      onClick={() => void activatePortableMode().then(() => flash('已生成 portable.flag 与同级 data/ 目录，重启后生效'))}
                      className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-[11px] font-medium"
                    >
                      一键切换为便携模式
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void exportAppConfig().then(() => flash('已导出 carbene-config.json'))}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px]"
                  >
                    导出配置 (.json)
                  </button>
                  <button
                    type="button"
                    onClick={() => void importAppConfig().then(() => flash('已导入配置'))}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px]"
                  >
                    导入配置 (.json)
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">L2 ONNX 推理槽位</span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 text-[11px]">
                    {capabilities?.onnx.ready ? '已挂载模型' : '槽位就绪'}
                  </span>
                </div>
                <p className="text-slate-400">{capabilities?.onnx.message}</p>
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
