import React from 'react';
import { Globe, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { isTauriRuntime, setNetworkProxy } from '../../kernel/kernelBridge';

export interface NetworkTabProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ctx: Record<string, any>;
}

export const NetworkTab: React.FC<NetworkTabProps> = ({ ctx }) => {
  const {
    isMobile,
    mirrorDrafts,
    modelMirrorMode,
    modelMirrorUrls,
    networkProxyMode,
    newMirrorInput,
    proxyDraftUrl,
    proxyStatus,
    resetModelMirrorUrls,
    setMirrorDrafts,
    setModelMirrorMode,
    setModelMirrorUrls,
    setNetworkProxyMode,
    setNetworkProxyUrl,
    setNewMirrorInput,
    setProxyDraftUrl,
    setProxyStatus,
  } = ctx;
  return (
    <>
          {/* 网络代理 */}
          {!isMobile && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 cb-text-accent" />
                网络代理
              </div>
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => {
                    void setNetworkProxy(networkProxyMode, proxyDraftUrl).then((st) => {
                      if (st) setProxyStatus(st);
                    });
                  }}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  title="重新探测系统代理并同步生效"
                >
                  <RefreshCw className="w-3 h-3" />
                  刷新探测
                </button>
              )}
            </div>

            <div className="bg-slate-950/60 p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  ['none', '无', '禁用代理，所有请求强制直连'],
                  ['system', '系统代理', '自动读取系统代理与环境变量（HTTP_PROXY / HTTPS_PROXY）'],
                  ['manual', '手动填写', '使用下方填写的 HTTP / HTTPS / SOCKS5 代理地址'],
                ] as const).map(([val, lbl, tip]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setNetworkProxyMode(val);
                      if (isTauriRuntime()) {
                        void setNetworkProxy(val, proxyDraftUrl).then((st) => {
                          if (st) setProxyStatus(st);
                        });
                      }
                    }}
                    title={tip}
                    className={`px-2 py-1.5 text-xs text-center transition-colors ${
                      networkProxyMode === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {networkProxyMode === 'manual' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={proxyDraftUrl}
                    onChange={(e) => setProxyDraftUrl(e.target.value)}
                    onBlur={() => {
                      setNetworkProxyUrl(proxyDraftUrl);
                      if (isTauriRuntime()) {
                        void setNetworkProxy('manual', proxyDraftUrl).then((st) => {
                          if (st) setProxyStatus(st);
                        });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setNetworkProxyUrl(proxyDraftUrl);
                        if (isTauriRuntime()) {
                          void setNetworkProxy('manual', proxyDraftUrl).then((st) => {
                            if (st) setProxyStatus(st);
                          });
                        }
                      }
                    }}
                    placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7890"
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:cb-border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setNetworkProxyUrl(proxyDraftUrl);
                      if (isTauriRuntime()) {
                        void setNetworkProxy('manual', proxyDraftUrl).then((st) => {
                          if (st) setProxyStatus(st);
                        });
                      }
                    }}
                    className="cb-btn-secondary px-2.5 py-1 text-xs shrink-0"
                  >
                    应用
                  </button>
                </div>
              )}

              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {networkProxyMode === 'none' && '直连'}
                {networkProxyMode === 'system' && (
                  proxyStatus?.systemProxy
                    ? <>系统代理：<code className="text-slate-200 font-mono">{proxyStatus.systemProxy}</code></>
                    : '未检测到系统代理，当前直连'
                )}
                {networkProxyMode === 'manual' && (
                  proxyStatus?.effectiveProxy
                    ? <>手动代理：<code className="text-slate-200 font-mono">{proxyStatus.effectiveProxy}</code></>
                    : '支持 http / https / socks5'
                )}
              </div>
            </div>
          </section>
          )}
          {/* 模型下载与镜像加速 */}
          <section className="pt-3 border-t border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 cb-text-accent" />
                模型下载与镜像加速
              </div>
              <button
                type="button"
                onClick={() => resetModelMirrorUrls()}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                title="恢复内置默认镜像列表"
              >
                <RotateCcw className="w-3 h-3" />
                重置默认镜像
              </button>
            </div>

            <div className="bg-slate-950/60 p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  ['auto', '智能加速', '自动探测系统代理、直连与镜像列表，失败自动切换'],
                  ['manual', '手动开启', '严格按下方镜像网址顺序加速下载'],
                  ['off', '关闭镜像', '仅直连 GitHub（自动跟随系统代理）'],
                ] as const).map(([val, lbl, tip]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setModelMirrorMode(val)}
                    title={tip}
                    className={`px-2 py-1.5 text-xs text-center transition-colors ${
                      modelMirrorMode === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                  镜像前缀（按优先级）
                </div>
                <div className="space-y-1">
                  {(mirrorDrafts as string[]).map((url: string, idx: number) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 w-4 text-right shrink-0">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        value={url}
                        onChange={(e) => {
                          const next = [...mirrorDrafts];
                          next[idx] = e.target.value;
                          setMirrorDrafts(next);
                        }}
                        onBlur={() => setModelMirrorUrls(mirrorDrafts)}
                        placeholder="https://gh-proxy.com/"
                        className="flex-1 min-w-0 bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:cb-border-accent"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = (mirrorDrafts as string[]).filter((_: string, i: number) => i !== idx);
                          setMirrorDrafts(next);
                          setModelMirrorUrls(next);
                        }}
                        className="cb-btn-ghost p-1 text-slate-400 hover:cb-text-danger shrink-0"
                        title="删除该镜像"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newMirrorInput}
                    onChange={(e) => setNewMirrorInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newMirrorInput.trim()) {
                        e.preventDefault();
                        const normalized = newMirrorInput.trim().endsWith('/')
                          ? newMirrorInput.trim()
                          : `${newMirrorInput.trim()}/`;
                        setModelMirrorUrls([...modelMirrorUrls, normalized]);
                        setNewMirrorInput('');
                      }
                    }}
                    placeholder="添加镜像前缀，例如 https://gh-proxy.com/"
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:cb-border-accent"
                  />
                  <button
                    type="button"
                    disabled={!newMirrorInput.trim()}
                    onClick={() => {
                      const raw = newMirrorInput.trim();
                      if (!raw) return;
                      const normalized = raw.endsWith('/') ? raw : `${raw}/`;
                      setModelMirrorUrls([...modelMirrorUrls, normalized]);
                      setNewMirrorInput('');
                    }}
                    className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40 shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    添加
                  </button>
                </div>
              </div>
            </div>
          </section>
    </>
  );
};
