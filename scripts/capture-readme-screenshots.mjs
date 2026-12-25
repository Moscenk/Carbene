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
const HOST = 'localhost';
const PORT = 4193;
const CDP_PORT = 9243;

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
    server.listen(PORT, HOST, () => resolve(server));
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
  const server = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-shot-'));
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

    await cdp.send('Page.navigate', { url: `http://${HOST}:${PORT}/` });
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

    // 确保开启大 π 键显示与孤对电子显示
    await cdp.evalJs(`(() => {
      const st = globalThis.__CARBENE_STORE__?.getState();
      if (!st) return;
      if (!st.showDelocalizedPi) st.toggleDelocalizedPi();
      if (!st.showLonePairs) st.toggleLonePairs();
    })()`);
    await sleep(600);

    // 1. 主工作台（暖白默认路线）
    await cdp.screenshot(path.join(assetsDir, 'screenshot-carbene-route.png'));

    // 2. 核化学实验室（选中 Ir-192 展示 β⁻ + γ 光子产物 & 无最多 6 步）
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.openNuclearModal?.(null)`);
    await sleep(700);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const irBtn = btns.find((b) => (b.textContent || '').includes('¹⁹²Ir'));
      irBtn?.click();
    })()`);
    await sleep(500);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-nuclear-lab.png'));
    await closeAllModals();

    // 3. 2D 节点编辑器
    await cdp.evalJs(`(() => {
      const st = globalThis.__CARBENE_STORE__?.getState();
      const n0 = st?.doc?.nodes?.[0];
      if (n0) {
        st.setEditorViewMode?.('2d');
        st.openNodeEditor?.(n0.id);
      }
    })()`);
    await sleep(800);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-node-editor-2d.png'));

    // 4. 3D 立体构建器
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setEditorViewMode?.('3d')`);
    await sleep(1200);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-node-editor-3d.png'));
    await closeAllModals();

    // 5. 设置中心
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setShowThemeModal?.(true)`);
    await sleep(600);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-settings.png'));
    await closeAllModals();

    // 6. Macro Lab 宏观实验
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setShowMacroLabModal?.(true)`);
    await sleep(900);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-macro-lab.png'));
    await closeAllModals();

    // 7. 元素周期表（选中 Cr）
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.setShowPeriodicModal?.(true)`);
    await sleep(600);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const cr = btns.find((b) => /\\bCr\\b/.test(b.textContent || '') && (b.textContent || '').includes('24'));
      cr?.click();
    })()`);
    await sleep(400);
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
    await sleep(600);
    await cdp.evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const trip = btns.find((b) => (b.textContent || '').includes('三线态') || (b.textContent || '').includes('Skell'));
      trip?.click();
    })()`);
    await sleep(600);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-triplet-atlas.png'));
    await closeAllModals();

    // 11. 2D 高配位 + 新版大 π 键 + IF7 零警告核验展板（2×4 真实新版 MoleculeSvg 渲染）
    const showcaseItems = [
      { title: '硫酸根 SO₄²⁻', sub: '4 配位 90° 十字 · 新版纯实线内切圆弧大 π 键', smiles: '[O-]S(=O)(=O)[O-]' },
      { title: '硫酸钠 Na₂SO₄', sub: '离子对 · 4 配位正交十字离域', smiles: '[Na+].[Na+].[O-]S(=O)(=O)[O-]' },
      { title: '2-溴-2-甲基丙烷', sub: '4 配位 90° 正交十字排布', smiles: 'CC(C)(C)Br' },
      { title: '硫酸 H₂SO₄', sub: '4 配位正交十字 · 紧凑成对孤对电子', smiles: 'OS(=O)(=O)O' },
      { title: '六氟化硫 SF₆', sub: '6 配位 60° 径向均匀排布', smiles: 'FS(F)(F)(F)(F)F' },
      { title: '七氟化碘 IF₇', sub: '7 配位 51.4° · 14e 主族扩壳零警告', smiles: 'FI(F)(F)(F)(F)(F)F' },
      { title: '富勒烯 C₆₀', sub: '平均键长基准 L̄ · 零红点零短双键粘连', smiles: 'C12=C3C4=C5C6=C1C7=C8C9=C1C%10=C%11C(=C29)C3=C2C3=C4C4=C5C5=C9C6=C7C6=C7C8=C1C1=C8C%10=C%10C%11=C2C2=C3C3=C4C4=C5C5=C%11C9=C6C6=C7C1=C1C8=C%10C2=C2C3=C4C3=C5C(=C%116)C1=C23' },
      { title: '萘 (Clar 迁移箭头)', sub: '统一 2px 线宽 · 1:1 虚实比 Clar 迁移箭头', smiles: 'c1ccc2ccccc2c1' },
    ];

    const capturedCards = [];
    for (const item of showcaseItems) {
      await cdp.evalJs(`(async () => {
        const st = globalThis.__CARBENE_STORE__?.getState();
        if (!st) return;
        st.clearCanvas?.();
        await st.importByNameOrSmiles(${JSON.stringify(item.smiles)});
      })()`);
      await sleep(800);
      const svgMarkup = await cdp.evalJs(`(() => {
        const cards = Array.from(document.querySelectorAll('[data-node-id]'));
        const card = cards[cards.length - 1];
        const svg = card?.querySelector('svg');
        if (!svg) return '';
        const clone = svg.cloneNode(true);
        const cs = getComputedStyle(document.documentElement);
        const bg = cs.getPropertyValue('--cb-mol-bg').trim() || '#FFFFFF';
        const bond = cs.getPropertyValue('--cb-bond').trim() || '#181715';
        const ink = cs.getPropertyValue('--cb-ink').trim() || '#181715';
        clone.setAttribute('style', 'width:100%;height:100%;--cb-mol-bg:' + bg + ';--cb-bond:' + bond + ';--cb-ink:' + ink + ';');
        return clone.outerHTML;
      })()`);
      capturedCards.push({ ...item, svgMarkup });
    }

    await cdp.evalJs(`((cards) => {
      const overlay = document.createElement('div');
      overlay.id = 'cb-showcase-board';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#FAF9F6;color:#181715;padding:24px 28px;font-family:"Sarasa UI SC","Microsoft YaHei",sans-serif;display:flex;flex-direction:column;gap:14px;';
      overlay.innerHTML = \`
        <div style="display:flex;align-items:baseline;justify-content:space-between;border-bottom:2px solid #181715;padding-bottom:10px;">
          <div style="font-size:21px;font-weight:700;letter-spacing:-0.2px;">Carbene v1.0.0 · 2D 高配位排布、新版大 π 键、富勒烯平均键长基准与 IF₇ 零警告核验</div>
          <div style="font-size:12px;font-family:monospace;color:#6E685C;">统一 2.0px 线宽 · 纯实线内切圆弧 · 1:1 Clar 迁移箭头</div>
        </div>
        <div style="flex:1;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(2,1fr);gap:14px;min-height:0;">
          \${cards.map((c) => \`
            <div style="border:1.5px solid #181715;background:#FFFFFF;display:flex;flex-direction:column;overflow:hidden;">
              <div style="background:#F3F0E8;border-bottom:1px solid #DDD6C7;padding:7px 11px;display:flex;flex-direction:column;gap:2px;">
                <div style="font-size:14px;font-weight:700;color:#181715;">\${c.title}</div>
                <div style="font-size:11px;color:#6E685C;">\${c.sub}</div>
              </div>
              <div style="flex:1;display:flex;align-items:center;justify-content:center;padding:8px;min-height:0;">\${c.svgMarkup}</div>
            </div>
          \`).join('')}
        </div>
      \`;
      document.body.appendChild(overlay);
    })(${JSON.stringify(capturedCards)})`);
    await sleep(350);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-2d-coordination-v100.png'));
    await cdp.evalJs(`document.getElementById('cb-showcase-board')?.remove()`);

    // 12. 移动端竖屏模式（390×844）
    await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState()?.loadTeachingCanvas?.()`);
    await sleep(600);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(800);
    await cdp.screenshot(path.join(assetsDir, 'screenshot-portrait-mobile.png'));

    console.log('[capture] ALL README SCREENSHOTS UPDATED SUCCESSFULLY');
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
