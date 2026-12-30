/**
 * Carbene Unified 120.00s 24-Scene Promo Engine (Zero npm deps — Node 22 + Edge CDP + FFmpeg)
 *
 * Variants (ALL share identical 24 scenes & exact 120.00s timeline):
 *   --variant=zh        1920×1080 landscape, Chinese UI & copy -> D:\Carbene\Carbene-v<ver>-promo-1080p.mp4
 *   --variant=en        1920×1080 landscape, English UI & copy -> D:\Carbene\Carbene-v<ver>-promo-en-1080p.mp4
 *   --variant=portrait  1080×1920 portrait,  Chinese UI & copy -> D:\Carbene\Carbene-v<ver>-promo-portrait-9x16.mp4
 *
 * Flags:
 *   --skip-capture      Reuse existing captured clips and re-encode MP4
 *   --skip-encode       Capture clips & generate HTML player only (fast EN CJK leak audit!)
 *   --only=id1,id2      Recapture only specific clip IDs
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildPromoPlayerHtml } from './player_builder.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const workspaceRoot = path.resolve(repoRoot, '..', '..');
const distDir = path.join(repoRoot, 'dist');
const fontsDir = path.join(repoRoot, 'public', 'fonts');
const outDir = path.join(repoRoot, 'docs', 'promo');
const boardsDir = path.join(outDir, 'boards');
const assetsDir = path.join(repoRoot, 'docs', 'assets');
const tmpPreviewDir = path.join(repoRoot, '.tmp-preview');

const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const appVersionTag = `v${pkg.version}`;
const config = JSON.parse(fs.readFileSync(path.join(scriptDir, 'scenes.json'), 'utf8'));
config.brand = config.brand || {};
config.brand.version = appVersionTag;
config.title = String(config.title || '').replace(/v\d+\.\d+\.\d+/, appVersionTag);
config.titleEn = String(config.titleEn || config.title || '').replace(/v\d+\.\d+\.\d+/, appVersionTag);

const variantArg = process.argv.find((a) => a.startsWith('--variant='));
const VARIANT = variantArg ? variantArg.slice('--variant='.length).trim() : 'zh';
if (!['zh', 'en', 'portrait'].includes(VARIANT)) {
  console.error(`ERROR: unknown --variant=${VARIANT} (expected zh | en | portrait)`);
  process.exit(1);
}
const IS_EN = VARIANT === 'en';
const IS_PORTRAIT = VARIANT === 'portrait';

const VARIANT_CFG = {
  zh: {
    vw: 1760, vh: 920, stageW: 1920, stageH: 1080,
    locale: 'zh', layoutMode: 'landscape',
    clipsDir: path.join(outDir, 'clips'), clipsRelPrefix: './clips',
    htmlName: 'promo_player.html',
    mp4Name: 'carbene_promo_1080p.mp4',
    rootMp4: `Carbene-${appVersionTag}-promo-1080p.mp4`,
  },
  en: {
    vw: 1760, vh: 920, stageW: 1920, stageH: 1080,
    locale: 'en', layoutMode: 'landscape',
    clipsDir: path.join(outDir, 'clips_en'), clipsRelPrefix: './clips_en',
    htmlName: 'promo_en_player.html',
    mp4Name: 'carbene_promo_en_1080p.mp4',
    rootMp4: `Carbene-${appVersionTag}-promo-en-1080p.mp4`,
  },
  portrait: {
    vw: 960, vh: 1120, stageW: 1080, stageH: 1920,
    locale: 'zh', layoutMode: 'portrait',
    clipsDir: path.join(outDir, 'clips_portrait'), clipsRelPrefix: './clips_portrait',
    htmlName: 'promo_portrait_player.html',
    mp4Name: 'carbene_promo_portrait_9x16.mp4',
    rootMp4: `Carbene-${appVersionTag}-promo-portrait-9x16.mp4`,
  },
}[VARIANT];

const VW = VARIANT_CFG.vw;
const VH = VARIANT_CFG.vh;
const FPS = config.fps || 30;
const clipsDir = VARIANT_CFG.clipsDir;

const skipCapture = process.argv.includes('--skip-capture');
const skipEncode = process.argv.includes('--skip-encode');
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const onlySet = onlyArg
  ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean))
  : null;
const shouldCapture = (clipId) => !skipCapture && (!onlySet || onlySet.has(clipId));

// Sync latest board PNGs from docs/assets/
fs.mkdirSync(boardsDir, { recursive: true });
fs.mkdirSync(clipsDir, { recursive: true });
if (fs.existsSync(assetsDir)) {
  for (const s of config.scenes || []) {
    if (s.kind === 'board_showcase' && s.image) {
      const src = path.join(assetsDir, s.image);
      const dst = path.join(boardsDir, s.image);
      if (fs.existsSync(src)) fs.copyFileSync(src, dst);
    }
  }
}

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('ERROR: dist/index.html not found. Please run `pnpm build` first.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.onnx': 'application/octet-stream',
  '.sqlite': 'application/octet-stream',
};

function startStaticServer(rootDir, extraMounts = {}) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      for (const [prefix, mountDir] of Object.entries(extraMounts)) {
        if (urlPath.startsWith(prefix)) {
          const rel = urlPath.slice(prefix.length).replace(/^\/+/, '');
          const fp = path.join(mountDir, rel);
          if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
            const ext = path.extname(fp).toLowerCase();
            res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
            fs.createReadStream(fp).pipe(res);
            return;
          }
        }
      }
      let filePath = path.join(rootDir, urlPath === '/' ? 'index.html' : urlPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, 'index.html');
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function findEdgeBinary() {
  const list = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ];
  return list.find((p) => fs.existsSync(p)) || null;
}

function findFfmpegBinary() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0) return 'ffmpeg';
  const list = [
    'C:\\Program Files (x86)\\FormatFactory\\ffmpeg.exe',
    'C:\\Program Files\\FormatFactory\\ffmpeg.exe',
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
  ];
  return list.find((p) => fs.existsSync(p)) || null;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
  }
  async open() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message));
        else res(m.result);
      }
    });
  }
  send(method, params = {}, timeoutMs = 45000) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          rej(new Error(`CDP timeout after ${timeoutMs}ms: ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        res: (v) => { clearTimeout(timer); res(v); },
        rej: (e) => { clearTimeout(timer); rej(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalVal(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r?.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'CDP eval error');
    }
    return r?.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDebugEndpoint(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {}
    await sleep(200);
  }
  throw new Error('Timed out waiting for Headless Edge CDP');
}

// === CJK Leak Auditor for EN variant ===
const enLeakMap = new Map();
async function scanEnCjkLeaks(cdp, clipId) {
  if (!IS_EN) return;
  const leaks = await cdp.evalVal(`(() => {
    const cjk = /[\\u4e00-\\u9fff]/;
    const out = new Set();
    const skip = (el) => {
      if (!el) return true;
      if (el.closest('[data-i18n-skip="true"]')) return true;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'CODE' || tag === 'PRE') return true;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return true;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return true;
      return false;
    };
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = (n.nodeValue || '').trim();
      if (!t || !cjk.test(t)) continue;
      if (t === '中文' || t === '简体中文' || t === '中/EN' || t === '中') continue;
      const p = n.parentElement;
      if (skip(p)) continue;
      out.add(t.slice(0, 120));
    }
    return Array.from(out).slice(0, 120);
  })()`);
  if (Array.isArray(leaks) && leaks.length > 0) {
    if (!enLeakMap.has(clipId)) enLeakMap.set(clipId, new Set());
    const set = enLeakMap.get(clipId);
    for (const s of leaks) set.add(s);
  }
}

async function waitFramesAndMs(cdp, ms = 80) {
  await cdp.evalVal(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  if (ms > 0) await sleep(ms);
}

async function settleLocale(cdp, ms = 260) {
  await sleep(IS_EN ? Math.max(ms, 300) : ms);
  if (IS_EN) {
    await cdp.evalVal(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  }
}

async function injectCursorAndRippleHelper(cdp) {
  await cdp.evalVal(`(() => {
    if (window.__cbRippleReady) return;
    window.__cbRippleReady = true;
    const style = document.createElement('style');
    style.textContent = \`
      @keyframes cbPromoRipple {
        0% { transform: translate(-50%, -50%) scale(0.45); opacity: 0.95; }
        100% { transform: translate(-50%, -50%) scale(2.15); opacity: 0; }
      }
      .__cb_promo_ripple {
        position: fixed; width: 34px; height: 34px; border-radius: 999px;
        border: 3px solid #C8231B; background: rgba(200,35,27,0.16);
        pointer-events: none; z-index: 999998;
        animation: cbPromoRipple 0.48s cubic-bezier(.16,1,.3,1) forwards;
      }
      #__cb_promo_cursor {
        position: fixed; left: 480px; top: 360px; width: 26px; height: 26px;
        pointer-events: none; z-index: 999999;
        filter: drop-shadow(0 2px 4px rgba(0,0,0,0.42));
        will-change: left, top, transform;
        transition: transform 0.08s ease-out;
      }
      #__cb_promo_cursor.pressing { transform: scale(0.84); }
    \`;
    document.head.appendChild(style);
    const cur = document.createElement('div');
    cur.id = '__cb_promo_cursor';
    cur.innerHTML = \`<svg width="26" height="26" viewBox="0 0 26 26" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M2 1.5L2 21.5L7.6 16.3L11.4 23.6L14.8 21.9L11.1 14.8L18.4 14.4L2 1.5Z" fill="#111111" stroke="#FFFFFF" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>\`;
    document.body.appendChild(cur);
    window.__cbCursorPos = { x: 480, y: 360 };
    window.__cbMoveCursor = (x, y) => {
      const cx = Math.max(4, Math.min(window.innerWidth - 4, Number(x) || 0));
      const cy = Math.max(4, Math.min(window.innerHeight - 4, Number(y) || 0));
      window.__cbCursorPos = { x: cx, y: cy };
      cur.style.left = cx + 'px';
      cur.style.top = cy + 'px';
    };
    window.__cbCursorPress = (down) => cur.classList.toggle('pressing', Boolean(down));
    window.__cbPulseAt = (x, y) => {
      window.__cbMoveCursor(x, y);
      cur.classList.add('pressing');
      setTimeout(() => cur.classList.remove('pressing'), 120);
      const el = document.createElement('div');
      el.className = '__cb_promo_ripple';
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 520);
    };
  })()`);
}

async function setCursorImmediate(cdp, x, y) {
  await cdp.evalVal(`window.__cbMoveCursor?.(${Math.round(x)}, ${Math.round(y)})`);
}

async function glideCursorTo(cdp, tx, ty, durationMs = 220) {
  const start = await cdp.evalVal(`window.__cbCursorPos || { x: 480, y: 360 }`);
  const sx = start?.x ?? 480;
  const sy = start?.y ?? 360;
  const dist = Math.hypot(tx - sx, ty - sy);
  if (dist < 4) { await setCursorImmediate(cdp, tx, ty); return; }
  const steps = Math.max(6, Math.min(12, Math.round(durationMs / 24)));
  const stepMs = durationMs / steps;
  const nx = -(ty - sy) / dist;
  const ny = (tx - sx) / dist;
  const arc = Math.min(24, dist * 0.08) * (tx >= sx ? 1 : -1);
  const mx = (sx + tx) / 2 + nx * arc;
  const my = (sy + ty) / 2 + ny * arc;
  for (let i = 1; i <= steps; i++) {
    const raw = i / steps;
    const t = 1 - Math.pow(1 - raw, 3);
    const inv = 1 - t;
    await cdp.evalVal(`window.__cbMoveCursor?.(${(inv*inv*sx + 2*inv*t*mx + t*t*tx).toFixed(1)}, ${(inv*inv*sy + 2*inv*t*my + t*t*ty).toFixed(1)})`);
    await sleep(stepMs);
  }
}

async function glideAndClickFn(cdp, finderBody, { ms = 210, hoverPause = 55, dblclick = false } = {}) {
  const pos = await cdp.evalVal(`(() => {
    const el = (() => { ${finderBody} })();
    if (!el) return null;
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  if (!pos) return false;
  await glideCursorTo(cdp, pos.x, pos.y, ms);
  if (hoverPause > 0) await sleep(hoverPause);
  return cdp.evalVal(`(() => {
    const el = (() => { ${finderBody} })();
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    window.__cbPulseAt?.(cx, cy);
    ${dblclick
      ? `el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));`
      : `el.click();`}
    return true;
  })()`);
}

const asArray = (v) => (Array.isArray(v) ? v : [v]);

async function glideAndClickAnyText(cdp, needles, { exact = false, scope = 'document', ms = 200, hoverPause = 50 } = {}) {
  const list = asArray(needles);
  const finder = `
    const root = ${scope};
    if (!root) return null;
    const keys = ${JSON.stringify(list)};
    const btns = Array.from(root.querySelectorAll('button, [role="button"]')).filter(b => b.offsetParent !== null);
    for (const k of keys) {
      const hit = btns.find(b => {
        const t = (b.textContent || '').trim();
        return ${exact ? 't === k' : 't.includes(k)'};
      });
      if (hit) return hit;
    }
    return null;
  `;
  return glideAndClickFn(cdp, finder, { ms, hoverPause });
}

async function glideAndClickAnyTitle(cdp, needles, { scope = 'document', ms = 200, hoverPause = 50 } = {}) {
  const list = asArray(needles);
  const finder = `
    const root = ${scope};
    if (!root) return null;
    const keys = ${JSON.stringify(list)};
    const btns = Array.from(root.querySelectorAll('button, [role="button"]')).filter(b => b.offsetParent !== null);
    for (const k of keys) {
      const hit = btns.find(b => (b.title || '').includes(k) || (b.getAttribute('aria-label') || '').includes(k));
      if (hit) return hit;
    }
    return null;
  `;
  return glideAndClickFn(cdp, finder, { ms, hoverPause });
}

async function glideAndClickSelector(cdp, selector, { ms = 200, hoverPause = 50 } = {}) {
  return glideAndClickFn(cdp, `return document.querySelector(${JSON.stringify(selector)});`, { ms, hoverPause });
}

async function clickAnyText(cdp, needles, { exact = false, scope = 'document' } = {}) {
  const list = asArray(needles);
  return cdp.evalVal(`(() => {
    const root = ${scope};
    if (!root) return false;
    const keys = ${JSON.stringify(list)};
    const btns = Array.from(root.querySelectorAll('button, [role="button"]')).filter(b => b.offsetParent !== null);
    for (const k of keys) {
      const hit = btns.find(b => {
        const t = (b.textContent || '').trim();
        return ${exact ? 't === k' : 't.includes(k)'};
      });
      if (hit) { hit.click(); return true; }
    }
    return false;
  })()`);
}

async function clickAnyTitle(cdp, needles, scope = 'document') {
  const list = asArray(needles);
  return cdp.evalVal(`(() => {
    const root = ${scope};
    if (!root) return false;
    const keys = ${JSON.stringify(list)};
    const btns = Array.from(root.querySelectorAll('button, [role="button"]')).filter(b => b.offsetParent !== null);
    for (const k of keys) {
      const hit = btns.find(b => (b.title || '').includes(k));
      if (hit) { hit.click(); return true; }
    }
    return false;
  })()`);
}

async function waitForSelector(cdp, selector, timeoutMs = 1800) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await cdp.evalVal(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return true;
    await sleep(60);
  }
  return false;
}

async function waitForAnyButtonText(cdp, needles, { exact = false, scope = 'document', timeoutMs = 1800 } = {}) {
  const list = asArray(needles);
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ok = await cdp.evalVal(`(() => {
      const root = ${scope};
      if (!root) return false;
      const keys = ${JSON.stringify(list)};
      const btns = Array.from(root.querySelectorAll('button, [role="button"]')).filter(b => b.offsetParent !== null);
      return keys.some(k => btns.some(b => {
        const t = (b.textContent || '').trim();
        return ${exact ? 't === k' : 't.includes(k)'};
      }));
    })()`);
    if (ok) return true;
    await sleep(60);
  }
  return false;
}

async function closeAllOverlays(cdp) {
  for (let i = 0; i < 3; i++) {
    await cdp.evalVal(`(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const inp = document.querySelector('header input[type="text"], header input:not([type])');
      if (inp) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(inp, '');
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.blur();
      }
    })()`);
    await sleep(110);
  }
  await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
  await sleep(100);
}

async function exitEditorIfNeeded(cdp) {
  await clickAnyText(cdp, ['完成并返回画布', '返回画布', 'Done']);
  await sleep(280);
}

async function ensureFlagship(cdp) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length >= 5`)) return;
    const ok = await clickAnyText(cdp, ['旗舰教学关', 'Flagship Tutorial', 'Load Flagship']);
    if (!ok) {
      await cdp.evalVal(`globalThis.__CARBENE_STORE__?.getState()?.loadTeachingCanvas?.('carbene')`);
    }
    for (let w = 0; w < 24; w++) {
      await sleep(260);
      if (await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length >= 5`)) return;
    }
  }
}

async function ensureSlots(cdp, slotKeys) {
  await cdp.evalVal(`(() => {
    const st = globalThis.__CARBENE_STORE__?.getState();
    if (!st || typeof st.openWidget !== 'function') return;
    const widgets = st.workspaceLayout?.widgets || {};
    for (const k of ${JSON.stringify(slotKeys)}) {
      if (widgets[k]) st.openWidget(k);
    }
  })()`);
  await sleep(240);
}

async function setThemeQuick(cdp, isDark = false) {
  await cdp.evalVal(`(() => {
    const st = globalThis.__CARBENE_STORE__?.getState();
    if (st?.setThemePreset) st.setThemePreset(${JSON.stringify(isDark ? 'bauhaus-dark' : 'bauhaus-warm')});
  })()`);
  await sleep(160);
}

async function fitCanvas(cdp) {
  await clickAnyTitle(cdp, ['适应全部卡片', '适应画布', 'Fit all', 'Fit']);
  await sleep(320);
}

async function openNewTab(cdp) {
  const clicked = await clickAnyTitle(cdp, ['新建画布标签页', 'New canvas tab', 'New Tab']);
  if (!clicked) {
    await cdp.evalVal(`globalThis.__CARBENE_STORE__?.getState()?.addCanvasTab?.()`);
  }
  await sleep(450);
}

async function prepareScratchTab(cdp) {
  // Reuse Tab #2 so total tabs stay <= 2 and WebGL/React never bloat!
  const tabCount = await cdp.evalVal(`(globalThis.__CARBENE_STORE__?.getState()?.tabs || []).length`);
  if (tabCount < 2) {
    await openNewTab(cdp);
  } else {
    await cdp.evalVal(`(() => {
      const st = globalThis.__CARBENE_STORE__?.getState();
      if (st?.tabs?.[1]?.id && typeof st.switchTab === 'function') st.switchTab(st.tabs[1].id);
      else {
        const btns = document.querySelectorAll('[data-tab-id], [role="tab"]');
        if (btns[1]) btns[1].click();
      }
    })()`);
    await sleep(220);
  }
  await cdp.evalVal(`(() => {
    const st = globalThis.__CARBENE_STORE__?.getState();
    if (st?.clearCanvas) st.clearCanvas();
  })()`);
  await sleep(280);
}

async function recordClip(cdp, clipId, durationSec, scriptFn) {
  const clipDir = path.join(clipsDir, clipId);
  fs.rmSync(clipDir, { recursive: true, force: true });
  fs.mkdirSync(clipDir, { recursive: true });

  const durationMs = Math.round(durationSec * 1000);
  const samples = [];
  let running = true;
  const t0 = Date.now();
  const virtualNow = () => Date.now() - t0;

  const captureLoop = (async () => {
    let idx = 0;
    while (running) {
      const nowMs = virtualNow();
      if (nowMs >= durationMs + 60) break;
      const shotStart = Date.now();
      try {
        const res = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
        const fn = `f_${String(idx++).padStart(4, '0')}.jpg`;
        fs.writeFileSync(path.join(clipDir, fn), Buffer.from(res.data, 'base64'));
        samples.push({ tMs: Math.max(0, Math.round(nowMs)), file: fn });
      } catch {}
      const spent = Date.now() - shotStart;
      if (spent < 33) await sleep(33 - spent);
    }
  })();

  const ctx = {
    sleep,
    waitUntilVirtual: async (targetMs) => {
      while (virtualNow() < targetMs) await sleep(20);
    },
  };

  try {
    await scriptFn(ctx);
  } finally {
    await ctx.waitUntilVirtual(durationMs);
    await scanEnCjkLeaks(cdp, clipId);
    running = false;
    await captureLoop;
  }

  const targetCount = Math.round(durationSec * FPS);
  const frameFiles = [];
  let si = 0;
  for (let i = 0; i < targetCount; i++) {
    const tMs = (i / FPS) * 1000;
    while (si + 1 < samples.length && Math.abs(samples[si + 1].tMs - tMs) <= Math.abs(samples[si].tMs - tMs)) si++;
    frameFiles.push(samples[si]?.file || samples[0]?.file || '');
  }
  fs.writeFileSync(
    path.join(clipDir, 'manifest.json'),
    JSON.stringify({ clipId, durationSec, fps: FPS, rawCount: samples.length, frameFiles }),
    'utf8'
  );
  console.log(`  [${VARIANT}] ${clipId} — ${samples.length} raw -> ${targetCount} @ ${FPS}fps`);
}

async function importViaStore(cdp, queries) {
  await cdp.evalVal(`(async () => {
    const st = globalThis.__CARBENE_STORE__?.getState();
    if (!st) return;
    for (const q of ${JSON.stringify(queries)}) {
      try { await st.importByNameOrSmiles(q); } catch {}
      await new Promise(r => setTimeout(r, 240));
    }
  })()`);
  let count = 0;
  for (let w = 0; w < 50; w++) {
    count = await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length`);
    if (count >= queries.length) break;
    await sleep(100);
  }
  return count;
}

async function recordStepped3DTrajectory(cdp, clipId, durationSec) {
  const clipDir = path.join(clipsDir, clipId);
  fs.rmSync(clipDir, { recursive: true, force: true });
  fs.mkdirSync(clipDir, { recursive: true });
  const totalFrames = Math.round(durationSec * FPS);
  const frameFiles = [];
  let frameIdx = 0;
  const snap = async () => {
    const res = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
    const fn = `f_${String(frameIdx++).padStart(4, '0')}.jpg`;
    fs.writeFileSync(path.join(clipDir, fn), Buffer.from(res.data, 'base64'));
    frameFiles.push(fn);
    return res.data.length;
  };

  const trajLabels = ['反应动画', 'Trajectory', 'Reaction Animation'];
  const singleLabels = ['单分子', 'Single'];
  const espLabels = ['极性', 'ESP'];
  const noneLabels = ['无面', 'No Surface', 'None'];

  await cdp.evalVal(`(() => {
    const tab = document.querySelector('[data-slot-tab="3d"]');
    tab?.click();
  })()`);
  await settleLocale(cdp, 280);

  const box3d = await cdp.evalVal(`(() => {
    const cv = document.querySelector('canvas');
    if (!cv) return null;
    const r = cv.getBoundingClientRect();
    if (r.width < 80 || r.height < 80) return null;
    return { left: Math.round(r.left), top: Math.round(r.top), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) };
  })()`);

  // Phase A: click trajectory toggle
  const trajPos = await cdp.evalVal(`(() => {
    const keys = ${JSON.stringify(trajLabels)};
    const btn = Array.from(document.querySelectorAll('[role="group"] button')).find(b => b.offsetParent !== null && keys.some(k => (b.textContent || '').includes(k)));
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  const startCur = box3d ? { x: box3d.cx + 16, y: box3d.cy + 16 } : { x: VW / 2, y: VH / 2 };
  await setCursorImmediate(cdp, startCur.x, startCur.y);

  for (let i = 0; i < 15; i++) {
    if (trajPos && i <= 11) {
      const t = 1 - Math.pow(1 - i / 11, 3);
      await setCursorImmediate(cdp, startCur.x + (trajPos.x - startCur.x) * t, startCur.y + (trajPos.y - startCur.y) * t);
    }
    if (i === 12) {
      await clickAnyText(cdp, trajLabels);
      for (let w = 0; w < 25; w++) {
        const ready = await cdp.evalVal(`Array.from(document.querySelectorAll('input[type="range"]')).some(sl => Number(sl.max) >= 10)`);
        if (ready) break;
        await sleep(120);
      }
      await sleep(220);
      await clickAnyTitle(cdp, ['暂停', 'Pause']);
      await cdp.evalVal(`(() => {
        const sl = Array.from(document.querySelectorAll('input[type="range"]')).find(s => Number(s.max) >= 10);
        if (sl) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          setter?.call(sl, '0');
          sl.dispatchEvent(new Event('input', { bubbles: true }));
          sl.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`);
      await waitFramesAndMs(cdp, 80);
    }
    await snap();
  }

  const maxFrame = await cdp.evalVal(`(() => {
    const sl = Array.from(document.querySelectorAll('input[type="range"]')).find(s => Number(s.max) >= 10);
    return sl ? Number(sl.max) : 0;
  })()`);
  const trajSteps = 75;
  if (box3d) {
    await setCursorImmediate(cdp, box3d.left + 28, box3d.top + 28);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box3d.cx, y: box3d.cy, button: 'left', clickCount: 1 });
  }
  for (let k = 0; k < trajSteps; k++) {
    const targetF = maxFrame > 0 ? Math.round((k / (trajSteps - 1)) * maxFrame) : 0;
    await cdp.evalVal(`(() => {
      const sl = Array.from(document.querySelectorAll('input[type="range"]')).find(s => Number(s.max) >= 10);
      if (sl) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(sl, String(${targetF}));
        sl.dispatchEvent(new Event('input', { bubbles: true }));
        sl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    if (box3d && k > 0) {
      const dx = Math.round((k / (trajSteps - 1)) * 44);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box3d.cx + dx, y: box3d.cy - Math.round(Math.sin((k / trajSteps) * Math.PI) * 5), button: 'left', buttons: 1 });
    }
    await waitFramesAndMs(cdp, 55);
    await snap();
  }
  if (box3d) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box3d.cx + 44, y: box3d.cy, button: 'left', clickCount: 1 });

  await clickAnyText(cdp, singleLabels, { exact: true });
  await sleep(300);
  await clickAnyText(cdp, espLabels, { exact: true });
  await sleep(550);
  const remain = Math.max(0, totalFrames - frameFiles.length);
  for (let r = 0; r < remain; r++) {
    await waitFramesAndMs(cdp, 45);
    await snap();
  }
  await scanEnCjkLeaks(cdp, clipId);
  await clickAnyText(cdp, noneLabels, { exact: true });

  fs.writeFileSync(path.join(clipDir, 'manifest.json'), JSON.stringify({ clipId, durationSec, fps: FPS, rawCount: frameFiles.length, frameFiles }), 'utf8');
  console.log(`  [${VARIANT}] ${clipId} — ${frameFiles.length} stepped frames @ ${FPS}fps`);
}

async function recordPredictionClip(cdp, clipId, queries, opts = {}) {
  const durationSec = opts.durationSec || 5.8;
  console.log(`  [${VARIANT}] start ${clipId}`);
  await closeAllOverlays(cdp);
  await setThemeQuick(cdp, false);
  await prepareScratchTab(cdp);
  await ensureSlots(cdp, ['reaction']);
  await cdp.evalVal(`document.querySelector('[data-slot-tab="reaction"]')?.click()`);
  if (opts.conditions) {
    await cdp.evalVal(`globalThis.__CARBENE_STORE__?.getState()?.setSandboxConditions?.(${JSON.stringify(opts.conditions)})`);
  }
  const count = await importViaStore(cdp, queries);
  console.log(`  [${VARIANT}] ${clipId} imported count=${count}`);
  if (count < queries.length) throw new Error(`${clipId} expected >= ${queries.length} cards, got ${count}`);
  await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await settleLocale(cdp, 240);
  await fitCanvas(cdp);
  await setCursorImmediate(cdp, Math.round(VW * 0.25), Math.round(VH * 0.45));

  await recordClip(cdp, clipId, durationSec, async (ctx) => {
    await ctx.waitUntilVirtual(120);
    for (let i = 0; i < queries.length; i++) {
      await glideAndClickFn(cdp, `
        const btns = Array.from(document.querySelectorAll('main button')).filter(b => {
          const t = b.title || '';
          return b.offsetParent !== null && (t.includes('多选加入反应推演') || t.includes('Select') || t.includes('Multi-select'));
        });
        return btns[${i}] || null;
      `, { ms: 150, hoverPause: 25 });
      await ctx.waitUntilVirtual(380 + i * 240);
    }
    const clickAt = 380 + queries.length * 240 + 140;
    await ctx.waitUntilVirtual(clickAt);
    await glideAndClickAnyText(cdp, ['自动推演', 'Predict Reaction', 'Predict'], { scope: `document.querySelector('main')`, ms: 180, hoverPause: 40 });
    await ctx.waitUntilVirtual(clickAt + 2200);
    const hasWrite = await clickAnyText(cdp, ['写入全套产物', 'Write All', 'Add All']);
    if (hasWrite) await sleep(350);
    await settleLocale(cdp, 240);
  });
}

async function captureEnBoards(cdp) {
  if (!IS_EN) return;
  // Board 1: coordination & aromatics in live English UI
  await closeAllOverlays(cdp);
  await prepareScratchTab(cdp);
  await cdp.evalVal(`(() => {
    const st = globalThis.__CARBENE_STORE__?.getState();
    if (st && !st.showDelocalizedPi) st.toggleDelocalizedPi();
  })()`);
  await importViaStore(cdp, ['O=S(=O)([O-])[O-]', 'OS(=O)(=O)O', 'FS(F)(F)(F)(F)F', 'c1ccc2ccccc2c1', 'c1ccccc1']);
  await fitCanvas(cdp);
  await settleLocale(cdp, 600);
  const s1 = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(boardsDir, 'en-board-coordination.png'), Buffer.from(s1.data, 'base64'));
  await scanEnCjkLeaks(cdp, 'en-board-coordination');

  // Board 2: Clar diradicals, [6]helicene, ferrocene & zigzag pi in live English UI
  await prepareScratchTab(cdp);
  await importViaStore(cdp, ['c1ccc2c(c1)ccc3c2c4c(cc3)ccc5c4c6ccccc6cc5', 'c1ccc2cc3cc4cc5cc6cc7ccccc7cc6cc5cc4cc3cc2c1', '[CH2+]C=C', 'O=[N+]([O-])[O-]']);
  await fitCanvas(cdp);
  await settleLocale(cdp, 600);
  const s2 = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(boardsDir, 'en-board-clar.png'), Buffer.from(s2.data, 'base64'));
  await scanEnCjkLeaks(cdp, 'en-board-clar');
  console.log('  [en] Captured live English showcase boards');
}

async function captureAllClips(edgeBin) {
  const { server, port } = await startStaticServer(distDir);
  const debugPort = 9280 + Math.floor(Math.random() * 400);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `carbene-promo-${VARIANT}-`));
  console.log(`[${VARIANT}] Launching Edge CDP (${VW}×${VH}, locale=${VARIANT_CFG.locale}, layout=${VARIANT_CFG.layoutMode})...`);

  const edgeProc = spawn(edgeBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    `--window-size=${VW},${VH}`,
    `http://127.0.0.1:${port}/`,
  ], { stdio: 'ignore' });

  let cdp;
  try {
    const page = await waitForDebugEndpoint(debugPort);
    cdp = new CdpClient(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: VW, height: VH, deviceScaleFactor: 1, mobile: IS_PORTRAIT,
    });
    await sleep(1600);

    // Bootstrap locale, layout mode & warm-white theme natively BEFORE reload
    await cdp.evalVal(`(() => {
      localStorage.setItem('carbene_name_display_locale', ${JSON.stringify(VARIANT_CFG.locale)});
      localStorage.setItem('carbene_viewport_layout_mode', ${JSON.stringify(VARIANT_CFG.layoutMode)});
      localStorage.setItem('carbene_theme_v2', JSON.stringify({ themeId: 'bauhaus-warm', styleTone: 'vivid', uiScale: 1, textScale: 1 }));
    })()`);
    await cdp.send('Page.reload', { ignoreCache: true });
    await sleep(3400);
    await injectCursorAndRippleHelper(cdp);
    await ensureFlagship(cdp);
    await setThemeQuick(cdp, false);
    if (!IS_PORTRAIT) {
      await clickAnyTitle(cdp, ['多栏', 'Multi Dock']);
    }
    await ensureSlots(cdp, ['3d', 'compute_card', 'geom_data']);
    await settleLocale(cdp, 500);

    // Capture live English showcase boards when running EN variant
    if (IS_EN && (!onlySet || onlySet.has('boards'))) {
      await captureEnBoards(cdp);
      // return to tab 0 (flagship)
      await cdp.evalVal(`document.querySelector('[data-tab-id], [role="tab"]')?.click()`);
      await sleep(400);
      await ensureFlagship(cdp);
    }

    // 01: Offline DB quick search + bottom-left Add Substance modal
    if (shouldCapture('01_kb_quick_add')) {
      await closeAllOverlays(cdp);
      await fitCanvas(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.4), Math.round(VH * 0.45));
      await recordClip(cdp, '01_kb_quick_add', 6.69, async (ctx) => {
        await glideAndClickSelector(cdp, 'header input[type="text"], header input:not([type])', { ms: 200, hoverPause: 25 });
        await cdp.evalVal(`(() => {
          const inp = document.querySelector('header input[type="text"], header input:not([type])');
          if (!inp) return;
          inp.focus();
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          setter?.call(inp, ${JSON.stringify(IS_EN ? 'Aspirin' : '阿司匹林')});
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await ctx.waitUntilVirtual(1250);
        await closeAllOverlays(cdp);
        await glideAndClickAnyText(cdp, ['添加物质', 'Add Substance'], { ms: 260, hoverPause: 50 });
        await waitForSelector(cdp, '[role="dialog"] input', 1500);
        await settleLocale(cdp, 650);
        await glideAndClickSelector(cdp, '[role="dialog"] input', { ms: 180, hoverPause: 30 });
        await cdp.evalVal(`(() => {
          const inp = document.querySelector('[role="dialog"] input');
          if (!inp) return;
          inp.focus();
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          setter?.call(inp, ${JSON.stringify(IS_EN ? 'Caffeine' : '咖啡因')});
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await waitForAnyButtonText(cdp, ['加入', 'Add'], { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1200 });
        await settleLocale(cdp, 550);
        await glideAndClickAnyText(cdp, ['加入画布', 'Add to Canvas', '加入', 'Add'], { scope: `document.querySelector('[role="dialog"]')`, ms: 200, hoverPause: 55 });
        await ctx.waitUntilVirtual(6100);
        await closeAllOverlays(cdp);
      });
    }

    // 02: HERO Auto-Predict + Live One-Click Bug Feedback Demo!
    if (shouldCapture('02_auto_predict')) {
      await closeAllOverlays(cdp);
      await prepareScratchTab(cdp);
      await ensureSlots(cdp, ['reaction']);
      await cdp.evalVal(`document.querySelector('[data-slot-tab="reaction"]')?.click()`);
      const cnt = await importViaStore(cdp, ['CCBr', '[Na+].[OH-]']);
      if (cnt < 2) throw new Error(`02_auto_predict expected 2 reactants, got ${cnt}`);
      await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      await settleLocale(cdp, 250);
      await fitCanvas(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.2), Math.round(VH * 0.45));

      await recordClip(cdp, '02_auto_predict', 7.0, async (ctx) => {
        await ctx.waitUntilVirtual(120);
        for (let i = 0; i < 2; i++) {
          await glideAndClickFn(cdp, `
            const btns = Array.from(document.querySelectorAll('main button')).filter(b => {
              const t = b.title || '';
              return b.offsetParent !== null && (t.includes('多选加入反应推演') || t.includes('Select') || t.includes('Multi-select'));
            });
            return btns[${i}] || null;
          `, { ms: 160, hoverPause: 25 });
          await ctx.waitUntilVirtual(380 + i * 280);
        }
        await ctx.waitUntilVirtual(760);
        await glideAndClickAnyText(cdp, ['自动推演', 'Predict Reaction', 'Predict'], { scope: `document.querySelector('main')`, ms: 180, hoverPause: 40 });
        await ctx.waitUntilVirtual(3100);
        await clickAnyText(cdp, ['写入全套产物', 'Write All', 'Add All']);
        await ctx.waitUntilVirtual(4200);
        const tabClicked = await glideAndClickSelector(cdp, '[data-slot-tab="reaction"]', { ms: 180, hoverPause: 40 });
        if (!tabClicked) {
          const textTabClicked = await glideAndClickAnyText(cdp, ['反应', 'Reaction', 'Rxn'], { exact: true, ms: 180, hoverPause: 40 });
          if (!textTabClicked) {
            await cdp.evalVal(`(() => {
              globalThis.__CARBENE_STORE__?.getState()?.openWidget?.('reaction');
              const btn = Array.from(document.querySelectorAll('button')).find((b) => {
                const t = (b.textContent || '').trim();
                return b.offsetParent !== null && (t === '反应' || t === 'Reaction' || t === 'Rxn');
              });
              btn?.click();
            })()`);
          }
        }
        await settleLocale(cdp, 260);
        await glideAndClickAnyText(cdp, ['能垒曲线', 'Barrier Curve'], { ms: 180, hoverPause: 40 });
        await ctx.waitUntilVirtual(5000);
        // Ensure the header feedback button is scrolled into the visible viewport before clicking
        await cdp.evalVal(`(() => {
          document.querySelectorAll('.overflow-y-auto').forEach((el) => {
            if ((el.textContent || '').includes('算错了？一键反馈问题') || (el.textContent || '').includes('Wrong result? Report bug')) {
              el.scrollTop = 0;
            }
          });
        })()`);
        // Click One-Click Reaction Bug Feedback button visibly!
        const fbOk = await glideAndClickAnyText(cdp, ['算错了？一键反馈问题', 'Wrong result? Report bug'], { ms: 200, hoverPause: 50 });
        await cdp.evalVal(`(() => {
          document.querySelectorAll('.overflow-y-auto').forEach((el) => {
            if ((el.textContent || '').includes('反馈反应计算错误') || (el.textContent || '').includes('Report Reaction Error')) {
              el.scrollTop = 0;
            }
          });
        })()`);
        console.log(`  [${VARIANT}] [02 feedback open]`, fbOk);
        await ctx.waitUntilVirtual(6850);
      });
      await cdp.evalVal(`document.querySelector('[data-tab-id], [role="tab"]')?.click()`);
      await sleep(400);
      await ensureFlagship(cdp);
      await cdp.evalVal(`document.querySelector('[data-slot-tab="3d"]')?.click()`);
      await fitCanvas(cdp);
    }

    // 03: 2D Node Editor -> Add All H -> Clean 2D -> 3D Stereo
    if (shouldCapture('03_editor_2d_3d')) {
      await closeAllOverlays(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.28), Math.round(VH * 0.36));
      await recordClip(cdp, '03_editor_2d_3d', 4.74, async (ctx) => {
        await ctx.waitUntilVirtual(150);
        await glideAndClickFn(cdp, `
          const nodes = Array.from(document.querySelectorAll('main div.cursor-grab')).filter(el => el.offsetParent !== null);
          return nodes[0] || null;
        `, { ms: 250, hoverPause: 60, dblclick: true });
        await ctx.waitUntilVirtual(1250);
        await glideAndClickAnyText(cdp, ['全部补齐氢', 'Add All H', 'Fill H'], { ms: 220, hoverPause: 45 });
        await ctx.waitUntilVirtual(2050);
        await glideAndClickAnyText(cdp, ['规范化', 'Clean 2D', 'Normalize'], { ms: 200, hoverPause: 45 });
        await ctx.waitUntilVirtual(2850);
        await glideAndClickAnyText(cdp, ['3D 立体', '3D View', '3D'], { ms: 220, hoverPause: 50 });
        await ctx.waitUntilVirtual(4150);
        await glideAndClickAnyText(cdp, ['完成并返回画布', 'Done'], { ms: 200, hoverPause: 45 });
      });
    }

    // 04: 3D Stepped Reaction Trajectory + ESP Polarity
    if (shouldCapture('04_3d_traj_smooth')) {
      await exitEditorIfNeeded(cdp);
      await closeAllOverlays(cdp);
      await sleep(500);
      await ensureSlots(cdp, ['3d']);
      await recordStepped3DTrajectory(cdp, '04_3d_traj_smooth', 4.0);
    }

    // 05: Toolbox -> Macro Lab
    if (shouldCapture('05_macro_lab')) {
      await closeAllOverlays(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.5), Math.round(VH * 0.4));
      await recordClip(cdp, '05_macro_lab', 6.7, async (ctx) => {
        await ctx.waitUntilVirtual(150);
        await glideAndClickAnyText(cdp, ['工具箱', 'Toolbox'], { exact: true, scope: `document.querySelector('header')`, ms: 220, hoverPause: 45 });
        await ctx.waitUntilVirtual(680);
        await glideAndClickAnyText(cdp, ['宏观实验模拟器', 'Macro Lab Simulator', '宏观实验', 'Macro Lab'], { ms: 200, hoverPause: 50 });
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        await ctx.waitUntilVirtual(1750);
        await glideAndClickAnyText(cdp, ['播放', 'Play'], { exact: true, ms: 220, hoverPause: 50 });
        await ctx.waitUntilVirtual(4500);
        await glideAndClickAnyText(cdp, ['温度 T(t)', 'Temp T(t)', 'T(t)'], { ms: 220, hoverPause: 50 });
      });
    }

    // 06: Mechanism Steps + Atlas
    if (shouldCapture('06_mech_atlas')) {
      await closeAllOverlays(cdp);
      await ensureSlots(cdp, ['reaction']);
      await cdp.evalVal(`document.querySelector('[data-slot-tab="reaction"]')?.click()`);
      await clickAnyText(cdp, ['详情', 'Details'], { exact: true, scope: `document.querySelector('main')` });
      await settleLocale(cdp, 350);
      await setCursorImmediate(cdp, Math.round(VW * 0.6), Math.round(VH * 0.45));
      await recordClip(cdp, '06_mech_atlas', 4.54, async (ctx) => {
        await ctx.waitUntilVirtual(150);
        await glideAndClickAnyText(cdp, ['第1步', 'Step 1'], { ms: 200, hoverPause: 40 });
        await ctx.waitUntilVirtual(1100);
        await glideAndClickAnyText(cdp, ['第 2 步', 'Step 2'], { ms: 200, hoverPause: 40 });
        await ctx.waitUntilVirtual(2050);
        await glideAndClickAnyText(cdp, ['百科图谱', 'Atlas'], { ms: 280, hoverPause: 55 });
        await ctx.waitUntilVirtual(3050);
        await glideAndClickAnyText(cdp, ['机理图谱', 'Mechanism Atlas'], { scope: `document.querySelector('[role="dialog"]')`, ms: 220, hoverPause: 50 });
      });
    }

    // 07: Bromobenzene Batch Isomer Enumeration
    if (shouldCapture('07_isomer_c6h5br')) {
      await closeAllOverlays(cdp);
      await prepareScratchTab(cdp);
      await importViaStore(cdp, ['Brc1ccccc1']);
      await fitCanvas(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.48), Math.round(VH * 0.44));
      await recordClip(cdp, '07_isomer_c6h5br', 4.5, async (ctx) => {
        await glideAndClickAnyText(cdp, ['工具箱', 'Toolbox'], { exact: true, scope: `document.querySelector('header')`, ms: 170, hoverPause: 35 });
        await waitForAnyButtonText(cdp, ['同分异构体展开', 'Isomer Explorer', '异构与共振'], { timeoutMs: 1400 });
        const isoOpened = await glideAndClickAnyText(cdp, ['同分异构体展开', 'Isomer Explorer', '异构与共振'], { ms: 170, hoverPause: 35 });
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        if (!isoOpened) {
          await cdp.evalVal(`(() => { const st = globalThis.__CARBENE_STORE__?.getState(); st?.setShowIsomerModal?.(true); })()`);
        }
        await waitForAnyButtonText(cdp, ['构造异构', 'Constitutional'], { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1600 });
        await glideAndClickAnyText(cdp, ['构造异构', 'Constitutional'], { scope: `document.querySelector('[role="dialog"]')`, ms: 170, hoverPause: 35 });
        await settleLocale(cdp, 700);
        for (let i = 1; i <= 10; i++) {
          await sleep(100);
          await cdp.evalVal(`(() => {
            const dlg = document.querySelector('[role="dialog"]');
            const sc = dlg && [dlg, ...Array.from(dlg.querySelectorAll('*'))].find(el => el.scrollHeight > el.clientHeight + 80);
            if (sc) sc.scrollTop = ${Math.round((i / 10) * 680)};
          })()`);
        }
        await ctx.waitUntilVirtual(4300);
      });
    }

    // 02b: Stereo (M) + 3D Aromatic Pi + Condensed Formula + Display Menu
    if (shouldCapture('02b_stereo_pi_live')) {
      await closeAllOverlays(cdp);
      await prepareScratchTab(cdp);
      await cdp.evalVal(`(() => {
        const st = globalThis.__CARBENE_STORE__?.getState();
        if (st && !st.showDelocalizedPi) st.toggleDelocalizedPi();
        if (st && !st.showCipLabels) st.toggleCipLabels();
      })()`);
      await importViaStore(cdp, ['c1ccc2c(c1)ccc3c2c4c(cc3)ccc5c4c6ccccc6cc5']);
      await ensureSlots(cdp, ['3d']);
      await fitCanvas(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.35), Math.round(VH * 0.45));
      await recordClip(cdp, '02b_stereo_pi_live', 7.2, async (ctx) => {
        await ctx.waitUntilVirtual(700);
        await glideAndClickAnyTitle(cdp, ['绘图参数', 'Display options', 'Display'], { ms: 240, hoverPause: 50 });
        await ctx.waitUntilVirtual(2600);
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        await ctx.waitUntilVirtual(3200);
        await importViaStore(cdp, ['[CH2+]C=CC=CC=C']);
        await fitCanvas(cdp);
        await ctx.waitUntilVirtual(6900);
      });
    }

    // 08a: Nuclear Chemistry Lab
    if (shouldCapture('08a_nuclear')) {
      await closeAllOverlays(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.5), Math.round(VH * 0.4));
      await recordClip(cdp, '08a_nuclear', 4.5, async (ctx) => {
        await glideAndClickAnyText(cdp, ['工具箱', 'Toolbox'], { exact: true, scope: `document.querySelector('header')`, ms: 160, hoverPause: 35 });
        await waitForAnyButtonText(cdp, ['核化学实验室', 'Nuclear Chemistry Lab', '核化学'], { timeoutMs: 1400 });
        const okNuc = await glideAndClickAnyText(cdp, ['核化学实验室', 'Nuclear Chemistry Lab', '核化学'], { ms: 150, hoverPause: 35 });
        if (!okNuc) {
          await cdp.evalVal(`globalThis.__CARBENE_STORE__?.getState()?.openNuclearModal?.(null)`);
        }
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        await waitForAnyButtonText(cdp, ['核素图与结合能曲线', 'Segrè Chart & Binding E'], { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1600 });
        await glideAndClickFn(cdp, `
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return null;
          return Array.from(dlg.querySelectorAll('button')).find(b => b.offsetParent !== null && (b.textContent || '').includes('Ra') && ((b.textContent || '').includes('226') || (b.textContent || '').includes('²²⁶'))) || null;
        `, { ms: 160, hoverPause: 35 });
        await settleLocale(cdp, 400);
        await glideAndClickAnyText(cdp, ['核素图与结合能曲线', 'Segrè Chart & Binding E'], { scope: `document.querySelector('[role="dialog"]')`, ms: 180, hoverPause: 35 });
        await ctx.waitUntilVirtual(4300);
      });
    }

    // 08a2: ¹⁹²Ir Decay Chain -> Canvas + 3D Subatomic Sphere
    if (shouldCapture('08a2_nuclear_canvas_live')) {
      await closeAllOverlays(cdp);
      await prepareScratchTab(cdp);
      await cdp.evalVal(`globalThis.__CARBENE_STORE__?.getState()?.openNuclearModal?.(null)`);
      await settleLocale(cdp, 550);
      await setCursorImmediate(cdp, Math.round(VW * 0.4), Math.round(VH * 0.4));
      await recordClip(cdp, '08a2_nuclear_canvas_live', 7.0, async (ctx) => {
        await ctx.waitUntilVirtual(280);
        await glideAndClickFn(cdp, `
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return null;
          return Array.from(dlg.querySelectorAll('button')).find(b => b.offsetParent !== null && (b.textContent || '').includes('¹⁹²Ir')) || null;
        `, { ms: 200, hoverPause: 50 });
        await sleep(450);
        await glideAndClickAnyText(cdp, ['写入画布', 'Insert Decay Chain', 'Add to Canvas'], { scope: `document.querySelector('[role="dialog"]')`, ms: 220, hoverPause: 50 });
        await sleep(800);
        await fitCanvas(cdp);
        await cdp.evalVal(`(() => {
          const st = globalThis.__CARBENE_STORE__?.getState();
          const nodes = st?.doc?.nodes || [];
          const gamma = nodes.find(n => (n.title || '').includes('γ') || (n.title || '').includes('photon')) || nodes[nodes.length - 1];
          if (gamma) st.setActiveNode?.(gamma.id);
        })()`);
        await ensureSlots(cdp, ['3d']);
        await ctx.waitUntilVirtual(6800);
      });
    }

    // 08b: Interactive 118-Element Periodic Table
    if (shouldCapture('08b_periodic')) {
      await closeAllOverlays(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.5), Math.round(VH * 0.4));
      await recordClip(cdp, '08b_periodic', 4.5, async (ctx) => {
        await glideAndClickAnyText(cdp, ['工具箱', 'Toolbox'], { exact: true, scope: `document.querySelector('header')`, ms: 160, hoverPause: 35 });
        await waitForAnyButtonText(cdp, ['元素周期表', 'Periodic Table'], { timeoutMs: 1200 });
        await glideAndClickAnyText(cdp, ['元素周期表', 'Periodic Table'], { ms: 160, hoverPause: 35 });
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        await waitForAnyButtonText(cdp, ['电负性', 'Electronegativity'], { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1500 });
        await glideAndClickAnyText(cdp, ['电负性', 'Electronegativity'], { scope: `document.querySelector('[role="dialog"]')`, ms: 180, hoverPause: 35 });
        await settleLocale(cdp, 380);
        await glideAndClickFn(cdp, `
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return null;
          return Array.from(dlg.querySelectorAll('button')).find(b => /\\bCr\\b/.test(b.textContent || '') && (b.textContent || '').includes('24')) || null;
        `, { ms: 200, hoverPause: 40 });
        await ctx.waitUntilVirtual(4300);
      });
    }

    // 09: Spectra + ELN + AI + Health
    if (shouldCapture('09_spectra_eln_ai')) {
      await closeAllOverlays(cdp);
      await ensureSlots(cdp, ['3d', 'compute_card', 'geom_data']);
      await settleLocale(cdp, 400);
      await setCursorImmediate(cdp, Math.round(VW * 0.55), Math.round(VH * 0.35));
      await recordClip(cdp, '09_spectra_eln_ai', 4.42, async (ctx) => {
        await ctx.waitUntilVirtual(120);
        await glideAndClickSelector(cdp, '[data-slot-tab="spec"]', { ms: 180, hoverPause: 35 });
        await ctx.waitUntilVirtual(900);
        await glideAndClickSelector(cdp, '[data-slot-tab="stoich"]', { ms: 200, hoverPause: 40 });
        await ctx.waitUntilVirtual(2000);
        await glideAndClickSelector(cdp, '[data-slot-tab="copilot"]', { ms: 200, hoverPause: 40 });
        await ctx.waitUntilVirtual(3100);
        await glideAndClickSelector(cdp, '[data-slot-tab="compute_card"]', { ms: 180, hoverPause: 40 });
      });
    }

    // 09b: Live 6-Tab Illustrated Manual Tour
    if (shouldCapture('09b_manual_live')) {
      await closeAllOverlays(cdp);
      await ensureFlagship(cdp);
      await setCursorImmediate(cdp, Math.round(VW * 0.25), Math.round(VH * 0.85));
      await recordClip(cdp, '09b_manual_live', 6.4, async (ctx) => {
        await ctx.waitUntilVirtual(180);
        await glideAndClickAnyTitle(cdp, ['说明文档', 'Keyboard shortcuts', 'Docs'], { ms: 220, hoverPause: 45 });
        await settleLocale(cdp, 450);
        await glideAndClickAnyText(cdp, ['2. 图面显示与渲染规则', '2. Display & Rendering', 'Rendering'], { scope: `document.querySelector('[role="dialog"]')`, ms: 220, hoverPause: 45 });
        await ctx.waitUntilVirtual(3000);
        await glideAndClickAnyText(cdp, ['4. 专业实验室与核化学', '4. Specialized Labs', 'Nuclear'], { scope: `document.querySelector('[role="dialog"]')`, ms: 220, hoverPause: 45 });
        await ctx.waitUntilVirtual(4600);
        await glideAndClickAnyText(cdp, ['6. 快捷键速查', '6. Shortcuts', 'Shortcuts'], { scope: `document.querySelector('[role="dialog"]')`, ms: 200, hoverPause: 45 });
        await ctx.waitUntilVirtual(6200);
      });
    }

    // 10: Single/Multi Adaptive Zero-Gap + Settings -> Dark Theme
    if (shouldCapture('10_layout_dark')) {
      await closeAllOverlays(cdp);
      await setThemeQuick(cdp, false);
      if (!IS_PORTRAIT) await clickAnyTitle(cdp, ['多栏', 'Multi Dock']);
      await ensureSlots(cdp, ['3d', 'compute_card', 'geom_data']);
      await settleLocale(cdp, 380);
      await setCursorImmediate(cdp, Math.round(VW * 0.65), Math.round(VH * 0.3));
      await recordClip(cdp, '10_layout_dark', 5.0, async (ctx) => {
        if (!IS_PORTRAIT) await glideAndClickAnyTitle(cdp, ['单栏', 'Single Dock'], { ms: 160, hoverPause: 30 });
        await sleep(320);
        await glideAndClickAnyText(cdp, ['设置', 'Settings'], { exact: true, scope: `document.querySelector('header')`, ms: 160, hoverPause: 30 });
        await waitForAnyButtonText(cdp, ['暗夜', 'Dark'], { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1200 });
        await glideAndClickAnyText(cdp, ['暗夜', 'Dark'], { scope: `document.querySelector('[role="dialog"]')`, ms: 150, hoverPause: 35 });
        await sleep(350);
        await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
        await ctx.waitUntilVirtual(4850);
      });
    }

    // 02c / 02d / 02e: Arene bromination, Alkene addition, Esterification
    if (shouldCapture('02c_predict_arene')) {
      await recordPredictionClip(cdp, '02c_predict_arene', ['c1ccccc1', 'BrBr', 'Br[Fe](Br)Br'], { durationSec: 5.9 });
    }
    if (shouldCapture('02d_predict_addition')) {
      await recordPredictionClip(cdp, '02d_predict_addition', ['C=C', 'BrBr'], { durationSec: 5.2 });
    }
    if (shouldCapture('02e_predict_ester')) {
      await recordPredictionClip(cdp, '02e_predict_ester', ['CC(=O)O', 'CCO', 'OS(=O)(=O)O'], { durationSec: 6.2, conditions: { tempK: 363 } });
    }
  } finally {
    if (cdp) cdp.close();
    try { edgeProc.kill(); } catch {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  if (IS_EN) {
    fs.mkdirSync(tmpPreviewDir, { recursive: true });
    const leakReport = {};
    let total = 0;
    for (const [k, s] of enLeakMap.entries()) {
      leakReport[k] = Array.from(s);
      total += s.size;
    }
    fs.writeFileSync(path.join(tmpPreviewDir, 'en_cjk_leaks.json'), JSON.stringify(leakReport, null, 2), 'utf8');
    console.log(`[en] CJK leak scan: ${total} unique leaking strings across ${enLeakMap.size} clips -> .tmp-preview/en_cjk_leaks.json`);
  }
}

async function encodeMp4FromCanvas(edgeBin, ffmpegBin) {
  const totalSec = config.scenes.reduce((acc, s) => acc + s.durationSec, 0);
  const totalFrames = Math.round(totalSec * FPS);
  const bgmFile = config.audio?.file ? path.join(outDir, config.audio.file) : null;
  const hasBgm = bgmFile && fs.existsSync(bgmFile);
  const mp4Path = path.join(outDir, VARIANT_CFG.mp4Name);

  const { server, port } = await startStaticServer(outDir, { '/fonts/': fontsDir });
  const debugPort = 9900 + Math.floor(Math.random() * 350);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `carbene-enc-${VARIANT}-`));

  console.log(`[${VARIANT}] Encoding ${totalFrames} frames (${totalSec.toFixed(2)}s @ ${FPS}fps, ${VARIANT_CFG.stageW}×${VARIANT_CFG.stageH})...`);

  const edgeProc = spawn(edgeBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    `--window-size=${VARIANT_CFG.stageW},${VARIANT_CFG.stageH}`,
    `http://127.0.0.1:${port}/${VARIANT_CFG.htmlName}`,
  ], { stdio: 'ignore' });

  const audioDelayMs = Math.round(((config.audio && Number(config.audio.delaySec)) || 0) * 1000);
  const audioLoops = Math.max(1, (config.audio && Number(config.audio.loops)) || 1);
  const ffArgs = ['-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(FPS), '-i', '-'];
  if (hasBgm) {
    if (audioLoops > 1) ffArgs.push('-stream_loop', String(audioLoops - 1));
    ffArgs.push('-i', bgmFile);
  }
  ffArgs.push(
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
    '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  );
  if (hasBgm) {
    const fadeStart = Math.max(0, totalSec - 2.2).toFixed(2);
    const afChain = [];
    if (audioDelayMs > 0) afChain.push(`adelay=${audioDelayMs}|${audioDelayMs}`);
    afChain.push(`apad=whole_dur=${totalSec.toFixed(2)}`);
    afChain.push(`afade=t=out:st=${fadeStart}:d=2.2`);
    ffArgs.push('-af', afChain.join(','));
    ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-t', totalSec.toFixed(2));
  }
  ffArgs.push('-movflags', '+faststart', mp4Path);

  const ffProc = spawn(ffmpegBin, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffStderr = '';
  ffProc.stderr.on('data', (c) => { ffStderr = (ffStderr + c.toString()).slice(-3000); });

  let cdp;
  try {
    const page = await waitForDebugEndpoint(debugPort);
    cdp = new CdpClient(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/${VARIANT_CFG.htmlName}` });
    for (let i = 0; i < 120; i++) {
      const st = await cdp.evalVal(`({ ready: Boolean(window.__promoReady), fn: typeof window.__promoRenderAt === 'function' })`);
      if (st && st.ready && st.fn) break;
      await sleep(150);
    }
    const startTs = Date.now();
    for (let f = 0; f < totalFrames; f++) {
      const t = f / FPS;
      const dataUrl = await cdp.evalVal(
        `(async () => { await window.__promoRenderAt(${t.toFixed(4)}); return document.getElementById('stage').toDataURL('image/jpeg', 0.94); })()`
      );
      const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
      if (!ffProc.stdin.write(buf)) await once(ffProc.stdin, 'drain');
      if ((f + 1) % 300 === 0 || f + 1 === totalFrames) {
        console.log(`  [${VARIANT}] frame ${f + 1}/${totalFrames} (${Math.round(((f + 1) / totalFrames) * 100)}%, ${((Date.now() - startTs) / 1000).toFixed(1)}s)`);
      }
    }
    ffProc.stdin.end();
    const [code] = await once(ffProc, 'close');
    if (code !== 0) throw new Error(`ffmpeg exit ${code}: ${ffStderr}`);
  } finally {
    if (cdp) cdp.close();
    try { edgeProc.kill(); } catch {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  const rootCopy = path.join(workspaceRoot, VARIANT_CFG.rootMp4);
  fs.copyFileSync(mp4Path, rootCopy);
  const mb = (fs.statSync(mp4Path).size / (1024 * 1024)).toFixed(2);
  console.log(`[${VARIANT}] DONE: ${rootCopy} (${mb} MB, ${totalSec.toFixed(2)}s)`);
}

async function main() {
  const edgeBin = findEdgeBinary();
  if (!edgeBin) throw new Error('Edge/Chrome not found');
  if (!skipCapture) {
    await captureAllClips(edgeBin);
  }
  const manifests = {};
  for (const s of config.scenes) {
    if (s.kind !== 'live_clip') continue;
    const mf = path.join(clipsDir, s.id, 'manifest.json');
    if (fs.existsSync(mf)) manifests[s.id] = JSON.parse(fs.readFileSync(mf, 'utf8'));
  }
  fs.writeFileSync(
    path.join(outDir, VARIANT_CFG.htmlName),
    buildPromoPlayerHtml(config, manifests, { variant: VARIANT, clipsRelPrefix: VARIANT_CFG.clipsRelPrefix }),
    'utf8'
  );
  console.log(`[${VARIANT}] Generated player: docs/promo/${VARIANT_CFG.htmlName}`);
  const ffmpegBin = findFfmpegBinary();
  if (ffmpegBin && !skipEncode) await encodeMp4FromCanvas(edgeBin, ffmpegBin);
  else if (!ffmpegBin) console.log('INFO: ffmpeg not found.');
}

main().catch((err) => {
  console.error(`PROMO [${VARIANT}] FAILED:`, err);
  process.exit(1);
});
