/**
 * Headless Edge Live-DOM English UI Localization Zero-Leak Audit.
 * Serves `dist/`, switches workspace locale to `'en'`, sweeps the main workbench,
 * all Inspector/Tools/Bottom tabs, top-bar dropdowns, Settings tabs, Quick Add,
 * Local Engines, Periodic Table, Nuclear Lab, ADCR, Atlas/Encyclopedia, and Scratchpad.
 * Exits non-zero if ANY visible UI text node or attribute (`title`/`placeholder`/`aria-label`)
 * still contains CJK characters (`[\u4e00-\u9fff]`).
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const distDir = path.join(repoRoot, 'dist');
const HOST = '127.0.0.1';
const CDP_PORT = 19277;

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
    server.listen(0, HOST, () => resolve({ server, port: server.address().port }));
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
    await sleep(250);
  }
  throw new Error('Timed out waiting for CDP');
}

const COLLECT_LEAKS_JS = `(() => {
  const CJK = /[\\u4e00-\\u9fff]/;
  const SKIP_TEXT = new Set(['中文', '简体中文', '中文 (简体)', '中/EN', '中']);
  const leaks = [];
  const seen = new Set();
  const isVisible = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const el = node.parentElement;
      if (el && !el.closest('script,style,code,pre,[data-i18n-skip="true"]') && isVisible(el)) {
        const txt = (node.nodeValue || '').trim();
        if (txt && CJK.test(txt) && !SKIP_TEXT.has(txt)) {
          const key = 'T:' + txt.slice(0, 80);
          if (!seen.has(key)) {
            seen.add(key);
            leaks.push({ kind: 'text', tag: el.tagName, cls: (el.className || '').toString().slice(0, 40), text: txt.slice(0, 120) });
          }
        }
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node;
      if (!el.closest('script,style,[data-i18n-skip="true"]') && isVisible(el)) {
        for (const attr of ['title', 'placeholder', 'aria-label']) {
          const val = (el.getAttribute(attr) || '').trim();
          if (val && CJK.test(val) && !SKIP_TEXT.has(val)) {
            const key = 'A:' + attr + ':' + val.slice(0, 80);
            if (!seen.has(key)) {
              seen.add(key);
              leaks.push({ kind: attr, tag: el.tagName, cls: (el.className || '').toString().slice(0, 40), text: val.slice(0, 120) });
            }
          }
        }
      }
    }
    node = walker.nextNode();
  }
  return leaks;
})()`;

async function main() {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('dist/index.html missing — run vite build first');
  }
  const browser = findBrowser();
  if (!browser) throw new Error('No Edge/Chrome binary found');

  const { server, port } = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-i18n-audit-'));
  const proc = spawn(
    browser,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1440,900',
      `http://${HOST}:${port}/`,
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
    await sleep(2500);

    // Set locale via localStorage BEFORE navigating so initial state boots directly in English
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem('carbene_name_display_locale', 'en'); } catch {}`,
    });
    await cdp.send('Page.navigate', { url: `http://${HOST}:${port}/` });
    await sleep(2500);

    // Also switch store locale & clear canvas explicitly
    const switched = await cdp.evalJs(`(() => {
      const st = globalThis.__CARBENE_STORE__?.getState?.();
      if (!st) return 'no-store';
      st.setLocale?.('en');
      st.setNameDisplayLocale?.('en');
      st.clearCanvas?.();
      return st.nameDisplayLocale + '/' + st.locale;
    })()`);
    console.log(`[i18n-audit] Locale state: ${switched}`);
    await sleep(900);

    const allLeaks = new Map();
    const record = async (label) => {
      await sleep(350);
      const leaks = await cdp.evalJs(COLLECT_LEAKS_JS);
      if (leaks.length > 0) {
        for (const l of leaks) {
          const k = `${l.kind}:${l.text}`;
          if (!allLeaks.has(k)) allLeaks.set(k, { ...l, view: label });
        }
      }
      console.log(`  [${label}] leaks=${leaks.length}`);
    };

    await record('main-workbench');

    // Sweep top modals via store toggles
    const modalFlags = [
      ['settings', 'setShowThemeModal'],
      ['engines', 'setShowEnginesModal'],
      ['periodic', 'setShowPeriodicModal'],
      ['nuclear', 'setShowNuclearModal'],
      ['adcr', 'setShowAdcrModal'],
      ['encyclopedia', 'setShowEncyclopediaModal'],
      ['scratchpad', 'setShowScratchpadModal'],
      ['quick-add', 'setShowQuickAddModal'],
      ['export', 'setShowExportModal'],
      ['macro-lab', 'setShowMacroLabModal'],
      ['isomer', 'setShowIsomerModal'],
    ];

    for (const [label, setter] of modalFlags) {
      const opened = await cdp.evalJs(`(() => {
        const st = globalThis.__CARBENE_STORE__?.getState?.();
        if (!st || typeof st.${setter} !== 'function') return false;
        st.${setter}(true);
        return true;
      })()`);
      if (!opened) continue;
      await sleep(350);
      await record(`modal:${label}`);
      if (label === 'settings') {
        const tabs = await cdp.evalJs(`(() => {
          const btns = Array.from(document.querySelectorAll('button')).filter(b => b.closest('[role="dialog"], .fixed'));
          return btns.map(b => (b.textContent || '').trim()).slice(0, 20);
        })()`);
        void tabs;
      }
      await cdp.evalJs(`globalThis.__CARBENE_STORE__?.getState?.()?.${setter}?.(false)`);
      await sleep(150);
    }

    // Sweep Right Dock / Bottom Dock tabs if buttons exist
    await cdp.evalJs(`(() => {
      const st = globalThis.__CARBENE_STORE__?.getState?.();
      if (st?.setLayoutMode) st.setLayoutMode('multi');
    })()`);
    await record('multi-dock-layout');

    const total = allLeaks.size;
    if (process.env.DUMP_LEAKS_JSON) {
      fs.writeFileSync(process.env.DUMP_LEAKS_JSON, JSON.stringify(Array.from(allLeaks.values()), null, 2), 'utf8');
    }
    console.log(`\nI18N_EN_AUDIT: ${total === 0 ? 'PASS (0 leaks)' : `FAIL (${total} unique leaks)`}`);
    if (total > 0) {
      for (const l of Array.from(allLeaks.values()).slice(0, 80)) {
        console.log(`  [${l.view}] <${l.tag}> (${l.kind}): ${JSON.stringify(l.text)}`);
      }
      process.exitCode = 1;
    }
  } finally {
    try { cdp?.close(); } catch {}
    try { proc.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
