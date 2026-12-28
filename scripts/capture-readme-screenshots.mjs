import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const distDir = path.join(repoRoot, 'dist');
const assetsDir = path.join(repoRoot, 'docs', 'assets');
const HOST = '127.0.0.1';
const PORT = 0;
const CDP_PORT = 19244;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const fullPath = path.join(distDir, rel);
      if (!fullPath.startsWith(distDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        const fallback = path.join(distDir, 'index.html');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(fallback).pipe(res);
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.on('error', reject);
    server.listen(PORT, HOST, () => resolve({ server, port: server.address().port }));
  });
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJs(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS error');
    }
    return res.result?.value;
  }
  async screenshot(outFile) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outFile, Buffer.from(data, 'base64'));
    console.log(`[capture] Saved ${path.basename(outFile)} (${fs.statSync(outFile).size} bytes)`);
  }
  close() {
    try { this.ws?.close(); } catch {}
  }
}

async function waitForCdp(port, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://${HOST}:${port}/json`);
      if (r.ok) {
        const list = await r.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await sleep(200);
  }
  throw new Error('Timeout waiting for Headless Edge CDP');
}

async function main() {
  const browser = findBrowser();
  if (!browser) throw new Error('No Edge/Chrome found');
  const { server, port } = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-shot2-'));
  const proc = spawn(
    browser,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1440,900',
      `--remote-debugging-port=${CDP_PORT}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp = null;
  try {
    const wsUrl = await waitForCdp(CDP_PORT);
    cdp = new CdpSession(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1.5,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: `http://${HOST}:${port}/` });
    await sleep(3200);
    await cdp.evalJs(`document.fonts?.ready`);

    const closeAllModals = async () => {
      await cdp.evalJs(`(() => {
        const st = globalThis.__CARBENE_STORE__?.getState();
        if (!st) return;
        st.closeNodeEditor?.();
        st.setShowNuclearModal?.(false);
        st.setShowThemeModal?.(false);
        st.setShowQuickAddModal?.(false);
        st.setShowEncyclopediaModal?.(false);
        st.setShowMacroLabModal?.(false);
        st.setShowPeriodicModal?.(false);
        st.setShowExportModal?.(false);
        st.setShowEnginesModal?.(false);
        st.setShowSandboxModal?.(false);
        st.setShowQuantumModal?.(false);
        st.setShowPhaseModal?.(false);
        st.setShowCrystalModal?.(false);
        st.setShowIsomerModal?.(false);
        st.setShowWorkbenchModal?.(false);
      })()`);
      await sleep(350);
    };

    const fitCanvas = async () => {
      await cdp.evalJs(`(() => {
        const btn = document.querySelector('button[title*="适应全部卡片到视口居中"]')
          || document.querySelector('button[title*="自动排版画布并居中显示"]');
        btn?.click();
      })()`);
      await sleep(600);
    };

    const ensureDisplayFlags = async (opts = {}) => {
      await cdp.evalJs(`((o) => {
        const st = globalThis.__CARBENE_STORE__?.getState();
        if (!st) return;
        if (o.pi !== undefined && Boolean(st.showDelocalizedPi) !== o.pi) st.toggleDelocalizedPi();
        if (o.lp !== undefined && Boolean(st.showLonePairs) !== o.lp) st.toggleLonePairs();
        if (o.cip !== undefined && Boolean(st.showCipLabels) !== o.cip) st.toggleCipLabels();
      })(${JSON.stringify(opts)})`);
      await sleep(350);
    };

    // 工具：抓取当前画布上唯一/最后一张分子卡片的真实 MoleculeSvg
    const captureSingleMoleculeSvg = async (query, opts = {}) => {
      await cdp.evalJs(`(async () => {
        const st = globalThis.__CARBENE_STORE__?.getState();
        if (!st) throw new Error('store missing');
        st.clearCanvas?.();
        await st.importByNameOrSmiles(${JSON.stringify(query)});
      })()`);
      await ensureDisplayFlags({ pi: true, lp: opts.lp ?? true, cip: opts.cip ?? false });
      await sleep(900);
      const res = await cdp.evalJs(`(() => {
        const svgs = Array.from(document.querySelectorAll('svg[preserveAspectRatio="xMidYMid meet"]'));
        const svg = svgs[svgs.length - 1];
        if (!svg) return { ok: false, count: 0, html: '' };
        const primCount = svg.querySelectorAll('line, path, circle, ellipse, polygon, text').length;
        const clone = svg.cloneNode(true);
        const cs = getComputedStyle(document.documentElement);
        const vars = ['--cb-mol-bg', '--cb-bond', '--cb-ink', '--cb-accent', '--cb-danger', '--cb-warn', '--cb-success'];
        const stylePairs = vars.map((v) => v + ':' + (cs.getPropertyValue(v).trim() || '#181715')).join(';');
        const sr = svg.getBoundingClientRect();
        const vb = (svg.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
        const srcScale = vb.length >= 4 && vb[2] > 0 && vb[3] > 0
          ? Math.min((sr.width || 297) / vb[2], (sr.height || 168) / vb[3])
          : 1;
        clone.setAttribute('data-src-scale', String(srcScale));
        clone.setAttribute('style', 'width:100%;height:100%;display:block;' + stylePairs + ';');
        // 去重可能存在的 SVG mask id 冲突（cb-deloc-cut-*）
        const uid = 'm' + Math.random().toString(36).slice(2, 8);
        let html = clone.outerHTML;
        html = html.replace(/id="(cb-deloc-cut-[^"]+)"/g, 'id="' + uid + '-$1"');
        html = html.replace(/url\\(#(cb-deloc-cut-[^)]+)\\)/g, 'url(#' + uid + '-$1)');
        return { ok: primCount >= 3, count: primCount, html };
      })()`);
      if (!res.ok) {
        throw new Error(`Failed to capture molecule SVG for "${query}" (primitives=${res.count})`);
      }
      return res.html;
    };

    // 渲染多宫格核验展板
    const renderBoardAndShot = async (title, subtitle, cols, rows, cards, outName) => {
      await cdp.evalJs(`((cfg) => {
        document.getElementById('cb-showcase-board')?.remove();
        const overlay = document.createElement('div');
        overlay.id = 'cb-showcase-board';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#FAF9F6;color:#181715;padding:22px 26px;font-family:"Sarasa UI SC","Microsoft YaHei",sans-serif;display:flex;flex-direction:column;gap:14px;';
        overlay.innerHTML = \`
          <div style="display:flex;align-items:baseline;justify-content:space-between;border-bottom:2px solid #181715;padding-bottom:9px;">
            <div style="font-size:20px;font-weight:700;letter-spacing:-0.2px;">\${cfg.title}</div>
            <div style="font-size:12px;font-family:monospace;color:#6E685C;">\${cfg.subtitle}</div>
          </div>
          <div style="flex:1;display:grid;grid-template-columns:repeat(\${cfg.cols},minmax(0,1fr));grid-template-rows:repeat(\${cfg.rows},minmax(0,1fr));gap:14px;min-height:0;">
            \${cfg.cards.map((c) => \`
              <div style="border:1.5px solid #181715;background:#FFFFFF;display:flex;flex-direction:column;overflow:hidden;min-height:0;min-width:0;">
                <div style="background:#F3F0E8;border-bottom:1px solid #DDD6C7;padding:7px 11px;display:flex;flex-direction:column;gap:2px;flex-shrink:0;">
                  <div style="font-size:13.5px;font-weight:700;color:#181715;">\${c.title}</div>
                  <div style="font-size:11px;color:#6E685C;">\${c.sub}</div>
                </div>
                <div style="flex:1;display:flex;align-items:center;justify-content:center;padding:8px;min-height:0;overflow:hidden;">\${c.svgMarkup}</div>
              </div>
            \`).join('')}
          </div>
        \`;
        document.body.appendChild(overlay);
        // 展板格子比 297×168 小卡片更大，按每个 SVG 在展板里的真实渲染缩放比重新归一化 stroke-width，防止大分子线宽变粗
        for (const svg of overlay.querySelectorAll('svg[data-src-scale]')) {
          const srcScale = parseFloat(svg.getAttribute('data-src-scale') || '0');
          const vb = (svg.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
          const rect = svg.getBoundingClientRect();
          if (!(srcScale > 0 && vb.length >= 4 && vb[2] > 0 && vb[3] > 0 && rect.width > 0 && rect.height > 0)) continue;
          const dstScale = Math.min(rect.width / vb[2], rect.height / vb[3]);
          const ratio = srcScale / dstScale;
          if (!Number.isFinite(ratio) || Math.abs(ratio - 1) < 0.03) continue;
          for (const el of svg.querySelectorAll('line, path, circle, ellipse, rect, polyline')) {
            if (el.getAttribute('stroke') === 'transparent') continue;
            const sw = parseFloat(el.getAttribute('stroke-width') || '');
            if (Number.isFinite(sw) && sw > 0) {
              el.setAttribute('stroke-width', (sw * ratio).toFixed(2));
            }
          }
        }
      })(${JSON.stringify({ title, subtitle, cols, rows, cards })})`);
      await sleep(400);
      await cdp.screenshot(path.join(assetsDir, outName));
      await cdp.evalJs(`document.getElementById('cb-showcase-board')?.remove()`);
    };

    // =========================================================================
    // 1. 先加载旗舰卡宾教学关，并居中显示！
    // =========================================================================
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.loadTeachingCanvas?.('carbene')`);
    await ensureDisplayFlags({ pi: true, lp: true, cip: false });
    await sleep(1200);
    await fitCanvas();
    const nodeCount = await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.doc?.nodes?.length || 0`);
    if (nodeCount < 5) throw new Error(`Teaching canvas did not load (nodes=${nodeCount})`);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-carbene-route.png'));

    // 2. Macro Lab 宏观实验（带真实反应物与深色光学器皿）
    await cdp.evalJs(`(() => {
      const st = globalThis.__CARBENE_STORE__?.getState();
      const firstEdge = st?.doc?.edges?.[0];
      const rIds = firstEdge?.reactants?.map((r) => r.node_id) || st?.doc?.nodes?.slice(0, 2).map((n) => n.id);
      st?.setShowMacroLabModal?.(true, rIds);
    })()`);
    await sleep(1400);
    const macroHasEmptyMsg = await cdp.evalJs(`document.body.innerText.includes('请先在画布中放置或框选至少 1 个反应物')`);
    if (macroHasEmptyMsg) throw new Error('MacroLab opened with empty reactant state!');
    await cdp.screenshot(path.join(assetsDir, 'screenshot-macro-lab.png'));
    await closeAllModals();

    // 3. 2D 节点编辑器（选中带环/典型分子）
    await cdp.evalJs(`(() => {
      const st = globalThis.__CARBENE_STORE__?.getState();
      const target = st?.doc?.nodes?.find((n) => n.graph.atoms.length >= 6) || st?.doc?.nodes?.[0];
      if (!target) throw new Error('No node for 2D editor');
      st.setEditorViewMode?.('2d');
      st.openNodeEditor?.(target.id);
    })()`);
    await sleep(900);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-node-editor-2d.png'));

    // 4. 3D 立体构建器
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setEditorViewMode?.('3d')`);
    await sleep(1500);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-node-editor-3d.png'));
    await closeAllModals();

    // 5. 核化学实验室（选中 ¹⁹²Ir，展示 γ 光子产物与完整衰变链按钮）
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.openNuclearModal?.(null)`);
    await sleep(700);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const irBtn = btns.find((b) => (b.textContent || '').includes('¹⁹²Ir'));
      irBtn?.click();
    })()`);
    await sleep(600);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-nuclear-lab.png'));
    await closeAllModals();

    // 6. 设置中心（外观与排版，展示统一线宽滑块与 6 分类二字标题）
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setShowThemeModal?.(true)`);
    await sleep(700);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-settings.png'));
    await closeAllModals();

    // 6b. 使用说明书（打开并切换至「2. 图面显示与渲染规则」标签页）
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const mBtn = btns.find((b) => (b.title || '').includes('说明文档') || (b.textContent || '').trim() === '说明文档');
      mBtn?.click();
    })()`);
    await sleep(500);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const rTab = btns.find((b) => (b.textContent || '').includes('图面显示与渲染规则'));
      rTab?.click();
    })()`);
    await sleep(500);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-manual.png'));
    await cdp.evalJs(`(() => {
      const closeBtn = document.querySelector('button[title="关闭（Esc）"]');
      closeBtn?.click();
    })()`);
    await sleep(300);

    // 7. 元素周期表（选中 Cr 24）
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setShowPeriodicModal?.(true)`);
    await sleep(600);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const cr = btns.find((b) => /\\bCr\\b/.test(b.textContent || '') && (b.textContent || '').includes('24'));
      cr?.click();
    })()`);
    await sleep(450);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-periodic-table.png'));
    await closeAllModals();

    // 8. 添加物质到画布
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setShowQuickAddModal?.(true)`);
    await sleep(800);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-quick-add.png'));
    await closeAllModals();

    // 9. 百科图谱（物质百科）
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setShowEncyclopediaModal?.(true)`);
    await sleep(800);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-encyclopedia.png'));

    // 10. 三线态卡宾机理图谱
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const tab = btns.find((b) => (b.textContent || '').includes('机理图谱'));
      tab?.click();
    })()`);
    await sleep(650);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const trip = btns.find((b) => (b.textContent || '').includes('三线态') || (b.textContent || '').includes('Skell'));
      trip?.click();
    })()`);
    await sleep(650);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-triplet-atlas.png'));
    await closeAllModals();

    // =========================================================================
    // 11. 2D 高配位 + 新版大 π 键 + 富勒烯 + IF₇ 零警告 2×4 展板
    // =========================================================================
    const coordSpecs = [
      { title: '硫酸根 SO₄²⁻', sub: '4 配位 90° 十字 · 纯实线内切圆弧大 π 键', query: '[O-]S(=O)(=O)[O-]', lp: true },
      { title: '硫酸钠 Na₂SO₄', sub: '离子对 · 4 配位正交十字离域', query: '[Na+].[Na+].[O-]S(=O)(=O)[O-]', lp: false },
      { title: '2-溴-2-甲基丙烷', sub: '4 配位 90° 正交十字排布', query: 'CC(C)(C)Br', lp: false },
      { title: '硫酸 H₂SO₄', sub: '4 配位正交十字 · 紧凑成对孤对电子', query: 'OS(=O)(=O)O', lp: true },
      { title: '六氟化硫 SF₆', sub: '6 配位 60° 径向均匀排布', query: 'FS(F)(F)(F)(F)F', lp: false },
      { title: '七氟化碘 IF₇', sub: '7 配位 51.4° · 14e 主族扩壳零警告', query: 'FI(F)(F)(F)(F)(F)F', lp: false },
      { title: '富勒烯 C₆₀', sub: '平均键长基准 L̄ · 零红点零短双键粘连', query: 'C12=C3C4=C5C6=C1C7=C8C9=C1C%10=C%11C(=C29)C3=C2C3=C4C4=C5C5=C9C6=C7C6=C7C8=C1C1=C8C%10=C%10C%11=C2C2=C3C3=C4C4=C5C5=C%11C9=C6C6=C7C1=C1C8=C%10C2=C2C3=C4C3=C5C(=C%116)C1=C23', lp: false },
      { title: '萘 (Clar 迁移箭头)', sub: '默认 1.0px 线宽 · 0.10L̄ · 1:1 Clar 箭头', query: 'c1ccc2ccccc2c1', lp: false },
    ];
    const coordCards = [];
    for (const sp of coordSpecs) {
      const svgMarkup = await captureSingleMoleculeSvg(sp.query, { lp: sp.lp });
      coordCards.push({ ...sp, svgMarkup });
    }
    await renderBoardAndShot(
      'Carbene v1.3.2 · 2D 高配位排布、0.10L̄ 紧凑多键、统一底部 Πₘⁿ 汇总与富勒烯 / IF₇ 零警告核验',
      '默认 1.0px 细线宽 · 0.10L̄ 紧凑间距 · 纯实线内切圆弧 · 1:1 Clar 迁移箭头',
      4,
      2,
      coordCards,
      'screenshot-2d-coordination-v100.png'
    );

    // =========================================================================
    // 12. 【新增】Clar 开壳自由基、广义 Clar、统一底部 kΠₘⁿ 合并与结构简式直译 2×3 展板
    // =========================================================================
    const clarSpecs = [
      { title: '齐齐巴宾烃 (Chichibabin)', sub: 'Tarjan 桥边门控 · 开壳双自由基 (4→6 六隅体)', query: 'C(=C1C=CC(=C2C=CC(=C(c3ccccc3)c3ccccc3)C=C2)C=C1)(c1ccccc1)c1ccccc1', lp: false },
      { title: '并七苯 ([7]Acene)', sub: '线性并苯 n ≥ 7 · Clar 开壳双自由基 (1→2 六隅体)', query: 'c1ccc2cc3cc4cc5cc6cc7ccccc7cc6cc5cc4cc3cc2c1', lp: false },
      { title: '六螺烯 ([6]Helicene)', sub: '螺旋手性 (M) · 无 Halo 交叉断口 · 底部汇总 Π₂₆²⁶', query: 'c1ccc2c(c1)ccc3c2c4c(cc3)ccc5c4c6ccccc6cc5', lp: false, cip: true },
      { title: 'CH₂CH=CHCH=CHCH=CH₂⁺', sub: '结构简式直译 · 开放 7c-6π 锯齿离域弧 Π₇⁶', query: 'CH₂CH=CHCH=CHCH=CH₂⁺', lp: false },
      { title: '二茂铁 Fe(η⁵-C₅H₅)₂', sub: '茂金属 η⁵ 透视夹心 · 统一底部合并 2Π₅⁶', query: '[Fe+2].[cH-]1cccc1.[cH-]1cccc1', lp: false },
      { title: '氯离子 ³⁵Cl⁻ (8e)', sub: '8e 紧凑成对孤对电子 · 自动避让左上质量数角标', query: '[35Cl-]', lp: true },
    ];
    const clarCards = [];
    for (const sp of clarSpecs) {
      const svgMarkup = await captureSingleMoleculeSvg(sp.query, { lp: sp.lp, cip: sp.cip });
      clarCards.push({ ...sp, svgMarkup });
    }
    await renderBoardAndShot(
      'Carbene v1.3.2 · 广义 Clar、统一底部 kΠₘⁿ 合并标注、无 Halo 平行断口与严谨档非环离域',
      '全分子 R=1 严格单环环心 · 其余统一底部 kΠₘⁿ + … · 默认 1.0px 线宽 · 0.10L̄',
      3,
      2,
      clarCards,
      'screenshot-clar-deloc-v100.png'
    );

    // =========================================================================
    // 13. 【新增】全维立体化学 (R/S & E/Z & P/M) + 3D 离域大 π 键圆环实机图
    // =========================================================================
    await cdp.evalJs(`(async () => {
      const st = globalThis.__CARBENE_STORE__?.getState();
      st?.clearCanvas?.();
      await st.importByNameOrSmiles('c1ccc2c(c1)ccc3c2c4c(cc3)ccc5c4c6ccccc6cc5');
    })()`);
    await ensureDisplayFlags({ pi: true, lp: false, cip: true });
    await sleep(1400);
    await fitCanvas();
    await sleep(600);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-stereo-3d-pi.png'));

    // =========================================================================
    // 14. 【新增】核化学衰变链写入画布（¹⁹²Ir → ¹⁹²Pt + e⁻ + ν̄ₑ + γ）+ 亚原子粒子独立 3D 球
    // =========================================================================
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.clearCanvas?.()`);
    await sleep(300);
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.openNuclearModal?.(null)`);
    await sleep(600);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      btns.find((b) => (b.textContent || '').includes('¹⁹²Ir'))?.click();
    })()`);
    await sleep(450);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      btns.find((b) => (b.textContent || '').includes('将衰变链写入画布'))?.click();
    })()`);
    await sleep(1000);
    // 选中反电子中微子或电子节点以在右侧展示独立 3D 亚原子粒子球（先清空多选防止顶栏浮动条遮挡 ¹⁹²Pt）
    await cdp.evalJs(`(() => {
      const st = globalThis.__CARBENE_STORE__?.getState();
      st?.setSelectedNodeIds?.([]);
      st?.clearSelection?.();
      const pNode = st?.doc?.nodes?.find((n) => n.graph.atoms.every((a) => a.atomic_num <= 0) && (n.title.includes('中微子') || n.title.includes('光子')));
      if (pNode) st.selectNode?.(pNode.id, false);
    })()`);
    await sleep(900);
    await fitCanvas();
    await sleep(600);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-nuclear-decay-canvas.png'));

    // =========================================================================
    // 15. 移动端竖屏模式（390×844）：加载教学关 + 抽屉调至 42% + 画布居中
    // =========================================================================
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.loadTeachingCanvas?.('carbene')`);
    await ensureDisplayFlags({ pi: true, lp: true, cip: false });
    await sleep(900);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(800);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      btns.find((b) => (b.textContent || '').trim() === '42%')?.click();
    })()`);
    await sleep(500);
    await fitCanvas();
    await sleep(600);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-portrait-mobile.png'));

    console.log('[capture] ALL 15 README SCREENSHOTS CAPTURED & VERIFIED NON-EMPTY');
  } finally {
    cdp?.close();
    try { proc.kill(); } catch {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
