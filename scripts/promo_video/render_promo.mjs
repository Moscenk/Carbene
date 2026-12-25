/**
 * Carbene v3 可复用声明式「真交互录屏 + 合成光标引导 + 30fps 逐帧 3D 轨迹 + 现代演播室合成」1080p 宣传片引擎
 *
 * 特点：
 *  - 零 npm 第三方依赖（Node 22 原生 fetch + WebSocket 驱动 Headless Edge CDP）
 *  - Phase 1: 在 1760×920 视口下真交互操作 dist/，注入高质量矢量鼠标光标与点击波纹，
 *             所有工具箱/弹窗/功能均展示真实鼠标移过去并点击打开的完整过程；
 *             3D 反应路径动画采用逐帧步进渲染采集，彻底消除软件 WebGL 掉帧卡顿
 *  - Phase 2: 在 1920×1080 简洁留白画框中以 1:1 像素锐利呈现（无莫名放大、无遮挡黑条），
 *             叠加动态矢量序幕、12 幕精确卡点与 Glass_Corridor.mp3 混流
 *  - 输出：
 *      1) docs/promo/clips/<clip_id>/manifest.json + f_XXXX.jpg（本地临时素材，gitignored）
 *      2) docs/promo/promo_player.html（可交互浏览器预览页）
 *      3) docs/promo/carbene_promo_1080p.mp4（H.264 BT.709 + AAC 192kbps faststart）
 *
 * 用法：
 *   node scripts/promo_video/render_promo.mjs
 *   node scripts/promo_video/render_promo.mjs --skip-capture   # 仅重新合成 MP4
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const distDir = path.join(repoRoot, 'dist');
const fontsDir = path.join(repoRoot, 'public', 'fonts');
const outDir = path.join(repoRoot, 'docs', 'promo');
const clipsDir = path.join(outDir, 'clips');
const config = JSON.parse(fs.readFileSync(path.join(scriptDir, 'scenes.json'), 'utf8'));
const skipCapture = process.argv.includes('--skip-capture');
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const onlySet = onlyArg
  ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean))
  : null;
const shouldCapture = (clipId) => !skipCapture && (!onlySet || onlySet.has(clipId));

const VW = config.viewport?.width || 1760;
const VH = config.viewport?.height || 920;
const FPS = config.fps || 30;

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('ERROR: dist/index.html not found. Please run `pnpm build` first.');
  process.exit(1);
}
fs.mkdirSync(clipsDir, { recursive: true });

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
        const fallback = path.join(rootDir, 'index.html');
        if (!fs.existsSync(fallback)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        filePath = fallback;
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
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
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
        position: fixed; left: 880px; top: 460px; width: 26px; height: 26px;
        pointer-events: none; z-index: 999999;
        transform: translate(0px, 0px);
        filter: drop-shadow(0 2px 4px rgba(0,0,0,0.42));
        will-change: left, top, transform;
        transition: transform 0.08s ease-out;
      }
      #__cb_promo_cursor.pressing {
        transform: scale(0.84);
      }
    \`;
    document.head.appendChild(style);

    const cur = document.createElement('div');
    cur.id = '__cb_promo_cursor';
    cur.innerHTML = \`<svg width="26" height="26" viewBox="0 0 26 26" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M2 1.5L2 21.5L7.6 16.3L11.4 23.6L14.8 21.9L11.1 14.8L18.4 14.4L2 1.5Z" fill="#111111" stroke="#FFFFFF" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>\`;
    document.body.appendChild(cur);

    window.__cbCursorPos = { x: 880, y: 460 };
    window.__cbMoveCursor = (x, y) => {
      const cx = Math.max(4, Math.min(window.innerWidth - 4, Number(x) || 0));
      const cy = Math.max(4, Math.min(window.innerHeight - 4, Number(y) || 0));
      window.__cbCursorPos = { x: cx, y: cy };
      cur.style.left = cx + 'px';
      cur.style.top = cy + 'px';
    };
    window.__cbCursorPress = (down) => {
      cur.classList.toggle('pressing', Boolean(down));
    };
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

async function glideCursorTo(cdp, tx, ty, durationMs = 240) {
  const start = await cdp.evalVal(`window.__cbCursorPos || { x: 880, y: 460 }`);
  const sx = start?.x ?? 880;
  const sy = start?.y ?? 460;
  const dist = Math.hypot(tx - sx, ty - sy);
  if (dist < 4) {
    await setCursorImmediate(cdp, tx, ty);
    return;
  }
  const steps = Math.max(6, Math.min(14, Math.round(durationMs / 24)));
  const stepMs = durationMs / steps;
  // Gentle perpendicular arc for natural human-like motion
  const nx = -(ty - sy) / dist;
  const ny = (tx - sx) / dist;
  const arc = Math.min(28, dist * 0.08) * (tx >= sx ? 1 : -1);
  const mx = (sx + tx) / 2 + nx * arc;
  const my = (sy + ty) / 2 + ny * arc;
  for (let i = 1; i <= steps; i++) {
    const raw = i / steps;
    const t = 1 - Math.pow(1 - raw, 3);
    const inv = 1 - t;
    const x = inv * inv * sx + 2 * inv * t * mx + t * t * tx;
    const y = inv * inv * sy + 2 * inv * t * my + t * t * ty;
    await cdp.evalVal(`window.__cbMoveCursor?.(${x.toFixed(1)}, ${y.toFixed(1)})`);
    await sleep(stepMs);
  }
}

async function getElementCenter(cdp, finderExpr) {
  return cdp.evalVal(`(() => {
    const el = (${finderExpr});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
}

async function glideAndClickFn(cdp, finderBody, { ms = 240, hoverPause = 70, dblclick = false, mousedown = false } = {}) {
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
  const ok = await cdp.evalVal(`(() => {
    const el = (() => { ${finderBody} })();
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    window.__cbPulseAt?.(cx, cy);
    ${dblclick
      ? `el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));`
      : mousedown
        ? `el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));`
        : `el.click();`}
    return true;
  })()`);
  return ok;
}

async function glideAndClickText(cdp, needle, { exact = false, scope = 'document', ms = 240, hoverPause = 70 } = {}) {
  const finder = `
    const root = ${scope};
    if (!root) return null;
    return Array.from(root.querySelectorAll('button, [role="button"]')).find(b => {
      if (b.offsetParent === null) return false;
      const t = (b.textContent || '').trim();
      return ${exact ? `t === ${JSON.stringify(needle)}` : `t.includes(${JSON.stringify(needle)})`};
    }) || null;
  `;
  return glideAndClickFn(cdp, finder, { ms, hoverPause });
}

async function glideAndClickSelector(cdp, selector, { ms = 240, hoverPause = 70 } = {}) {
  const finder = `return document.querySelector(${JSON.stringify(selector)});`;
  return glideAndClickFn(cdp, finder, { ms, hoverPause });
}

async function waitForSelector(cdp, selector, timeoutMs = 1800) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ok = await cdp.evalVal(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (ok) return true;
    await sleep(60);
  }
  return false;
}

async function waitForButtonText(cdp, needle, { exact = false, scope = 'document', timeoutMs = 1800 } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ok = await cdp.evalVal(`(() => {
      const root = ${scope};
      if (!root) return false;
      return Array.from(root.querySelectorAll('button, [role="button"]')).some(b => {
        if (b.offsetParent === null) return false;
        const t = (b.textContent || '').trim();
        return ${exact ? `t === ${JSON.stringify(needle)}` : `t.includes(${JSON.stringify(needle)})`};
      });
    })()`);
    if (ok) return true;
    await sleep(60);
  }
  return false;
}

async function glideAndClickTitle(cdp, needle, { scope = 'document', ms = 240, hoverPause = 70 } = {}) {
  const finder = `
    const root = ${scope};
    if (!root) return null;
    return Array.from(root.querySelectorAll('button, [role="button"]')).find(b => {
      if (b.offsetParent === null) return false;
      return (b.title || '').includes(${JSON.stringify(needle)});
    }) || null;
  `;
  return glideAndClickFn(cdp, finder, { ms, hoverPause });
}

async function clickText(cdp, needle, opts = {}) {
  const { exact = false, scope = 'document' } = opts;
  return cdp.evalVal(`(() => {
    const root = ${scope};
    if (!root) return false;
    const hit = Array.from(root.querySelectorAll('button, [role="button"]')).find(b => {
      if (b.offsetParent === null) return false;
      const t = (b.textContent || '').trim();
      return ${exact ? `t === ${JSON.stringify(needle)}` : `t.includes(${JSON.stringify(needle)})`};
    });
    if (hit) { hit.click(); return true; }
    return false;
  })()`);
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
    await sleep(140);
  }
  await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
  await sleep(120);
}

async function exitEditorIfNeeded(cdp) {
  await cdp.evalVal(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => {
      const t = (b.textContent || '').trim();
      return (t.includes('完成并返回画布') || t.includes('返回画布')) && b.offsetParent !== null;
    });
    btn?.click();
  })()`);
  await sleep(300);
}

async function ensureFlagship(cdp) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length >= 5`)) return;
    await cdp.evalVal(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => (x.textContent || '').includes('旗舰教学关'));
      if (b) { b.click(); return true; }
      return false;
    })()`);
    for (let w = 0; w < 24; w++) {
      await sleep(300);
      if (await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length >= 5`)) return;
    }
  }
}

async function ensureSlots(cdp, labels) {
  await clickText(cdp, '组件', { exact: true, scope: `document.querySelector('header')` });
  await sleep(220);
  await cdp.evalVal(`(() => {
    const menu = Array.from(document.querySelectorAll('div[style*="fixed"]')).find(d => d.textContent.includes('重置宽度'));
    if (!menu) return;
    for (const label of ${JSON.stringify(labels)}) {
      const row = Array.from(menu.querySelectorAll('button')).find(b => b.textContent.includes(label) && b.textContent.trim().endsWith('关'));
      row?.click();
    }
  })()`);
  await sleep(260);
  await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(220);
}

async function setThemeQuick(cdp, label) {
  await clickText(cdp, '设置', { exact: true, scope: `document.querySelector('header')` });
  await sleep(280);
  await cdp.evalVal(`(() => {
    const dlg = document.querySelector('[role="dialog"]');
    const btn = Array.from(dlg?.querySelectorAll('button') || []).find(b => (b.textContent || '').trim().includes(${JSON.stringify(label)}));
    btn?.click();
  })()`);
  await sleep(160);
  await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(220);
}

/**
 * 实时录制一段真交互片段（按真实耗时抓取并重采样成 30fps manifest.json）
 */
async function recordClip(cdp, clipId, durationSec, scriptFn) {
  const clipDir = path.join(clipsDir, clipId);
  fs.rmSync(clipDir, { recursive: true, force: true });
  fs.mkdirSync(clipDir, { recursive: true });

  const durationMs = Math.round(durationSec * 1000);
  const samples = [];
  let running = true;
  let paused = false;
  let pausedOffsetMs = 0;
  let pauseStartMs = 0;

  const t0 = Date.now();
  const virtualNow = () => (paused ? pauseStartMs : Date.now()) - t0 - pausedOffsetMs;

  const captureLoop = (async () => {
    let idx = 0;
    while (running) {
      if (paused) {
        await sleep(30);
        continue;
      }
      const nowMs = virtualNow();
      if (nowMs >= durationMs + 60) break;
      const shotStart = Date.now();
      try {
        const res = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
        const fn = `f_${String(idx++).padStart(4, '0')}.jpg`;
        fs.writeFileSync(path.join(clipDir, fn), Buffer.from(res.data, 'base64'));
        samples.push({ tMs: Math.max(0, Math.round(nowMs)), file: fn });
      } catch {
        // ignore transient frame error
      }
      const spent = Date.now() - shotStart;
      if (spent < 33) await sleep(33 - spent);
    }
  })();

  const ctx = {
    sleep,
    waitUntilVirtual: async (targetMs) => {
      while (virtualNow() < targetMs) await sleep(20);
    },
    pauseCapture: () => {
      if (!paused) { paused = true; pauseStartMs = Date.now(); }
    },
    resumeCapture: () => {
      if (paused) { pausedOffsetMs += Date.now() - pauseStartMs; paused = false; }
    },
  };

  try {
    await scriptFn(ctx);
  } finally {
    await ctx.waitUntilVirtual(durationMs);
    running = false;
    await captureLoop;
  }

  // 重采样至精确 FPS 索引表
  const targetCount = Math.round(durationSec * FPS);
  const frameFiles = [];
  let si = 0;
  for (let i = 0; i < targetCount; i++) {
    const tMs = (i / FPS) * 1000;
    while (si + 1 < samples.length && Math.abs(samples[si + 1].tMs - tMs) <= Math.abs(samples[si].tMs - tMs)) {
      si++;
    }
    frameFiles.push(samples[si]?.file || samples[0]?.file || '');
  }

  fs.writeFileSync(
    path.join(clipDir, 'manifest.json'),
    JSON.stringify({ clipId, durationSec, fps: FPS, rawCount: samples.length, frameFiles }),
    'utf8'
  );
  console.log(`  [clip] ${clipId} — ${samples.length} raw frames captured -> ${targetCount} @ ${FPS}fps`);
}

/**
 * 通过顶栏搜索快速向当前画布导入指定物质（用于录前准备场景）
 */
async function importSubstanceBySearch(cdp, query, matchHint) {
  await cdp.evalVal(`(() => {
    const inp = document.querySelector('header input[type="text"], header input:not([type])');
    if (!inp) return;
    inp.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(inp, ${JSON.stringify(query)});
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);

  // Poll until matching dropdown row mounts (up to 2500ms), then dispatch a single mousedown
  let picked = { ok: false };
  const t0 = Date.now();
  while (Date.now() - t0 < 2500) {
    picked = await cdp.evalVal(`(() => {
      const rows = Array.from(document.querySelectorAll('.cb-bauhaus-card div.cursor-pointer, [role="listbox"] [role="option"], body div.cursor-pointer'));
      const hint = ${JSON.stringify(matchHint || query)};
      const q = ${JSON.stringify(query)};
      const row = rows.find(el => {
        const r = el.getBoundingClientRect();
        if (r.height < 20 || r.height > 92 || r.width < 120) return false;
        const t = el.textContent || '';
        return t.includes(q) && (hint ? t.includes(hint) : true);
      }) || rows.find(el => {
        const r = el.getBoundingClientRect();
        if (r.height < 20 || r.height > 92 || r.width < 120) return false;
        return (el.textContent || '').trim().startsWith(q);
      });
      if (!row) return { ok: false };
      row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      return { ok: true, text: (row.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 80) };
    })()`);
    if (picked?.ok) break;
    await sleep(100);
  }
  await sleep(600);
  await cdp.evalVal(`(() => {
    const inp = document.querySelector('header input[type="text"], header input:not([type])');
    if (inp) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inp, '');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.blur();
    }
    document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  })()`);
  await sleep(220);
  return picked;
}

async function waitFramesAndMs(cdp, ms = 60) {
  await cdp.evalVal(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  if (ms > 0) await sleep(ms);
}

/**
 * 确定性 30fps 逐帧步进录制 3D 反应路径动画 + ESP 静电势表面
 * 每一输出帧独立渲染并采集，彻底消除软件 WebGL 掉帧/重复帧卡顿！
 */
async function recordStepped3DTrajectory(cdp, clipId, durationSec) {
  const clipDir = path.join(clipsDir, clipId);
  fs.rmSync(clipDir, { recursive: true, force: true });
  fs.mkdirSync(clipDir, { recursive: true });

  const totalFrames = Math.round(durationSec * FPS); // 4.00s -> 120 frames
  const frameFiles = [];
  let frameIdx = 0;

  const snap = async () => {
    const res = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
    const fn = `f_${String(frameIdx++).padStart(4, '0')}.jpg`;
    fs.writeFileSync(path.join(clipDir, fn), Buffer.from(res.data, 'base64'));
    frameFiles.push(fn);
    return res.data.length;
  };

  // Phase A (frames 0..14, 0.50s): Cursor glides from 3D canvas center to 「反应动画」 and clicks
  const modeBtnPos = await cdp.evalVal(`(() => {
    const root = document.querySelector('[aria-label="3D 视图模式"]');
    const btn = Array.from(root?.querySelectorAll('button') || []).find(b => (b.textContent || '').includes('反应动画'));
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  const box3d = await cdp.evalVal(`(() => {
    const cv = document.querySelector('[data-dock-slot="right1"] canvas');
    if (!cv) return null;
    const r = cv.getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) };
  })()`);
  const startCur = box3d ? { x: box3d.cx + 20, y: box3d.cy + 15 } : { x: 1100, y: 400 };
  await setCursorImmediate(cdp, startCur.x, startCur.y);

  for (let i = 0; i < 15; i++) {
    if (modeBtnPos && i <= 11) {
      const t = 1 - Math.pow(1 - i / 11, 3);
      await setCursorImmediate(
        cdp,
        startCur.x + (modeBtnPos.x - startCur.x) * t,
        startCur.y + (modeBtnPos.y - startCur.y) * t
      );
    }
    if (i === 12) {
      await cdp.evalVal(`(() => {
        const root = document.querySelector('[aria-label="3D 视图模式"]');
        const btn = Array.from(root?.querySelectorAll('button') || []).find(b => (b.textContent || '').includes('反应动画'));
        if (btn) {
          const r = btn.getBoundingClientRect();
          window.__cbPulseAt?.(r.left + r.width / 2, r.top + r.height / 2);
          btn.click();
        }
      })()`);
      // Wait for trajectory slider to mount and stabilize
      for (let w = 0; w < 30; w++) {
        const ready = await cdp.evalVal(`(() => {
          const sl = document.querySelector('[data-dock-slot="right1"] input[type="range"]');
          return sl && Number(sl.max) >= 10;
        })()`);
        if (ready) break;
        await sleep(120);
      }
      await sleep(300);
      // Pause autoplay and jump to frame 0 deterministically
      await cdp.evalVal(`(() => {
        const pauseBtn = document.querySelector('[data-dock-slot="right1"] button[title="暂停"]');
        pauseBtn?.click();
        const sl = document.querySelector('[data-dock-slot="right1"] input[type="range"]');
        if (sl) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          setter?.call(sl, '0');
          sl.dispatchEvent(new Event('input', { bubbles: true }));
          sl.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`);
      await waitFramesAndMs(cdp, 90);
    }
    await snap();
  }

  // Phase B (frames 15..89, 2.50s = 75 unique frames!): smooth stepped 3D trajectory
  const maxFrame = await cdp.evalVal(`(() => {
    const sl = document.querySelector('[data-dock-slot="right1"] input[type="range"]');
    return sl ? Number(sl.max) : 0;
  })()`);
  const trajSteps = 75;
  const sizes = [];
  // Park cursor gracefully slightly off-center so it doesn't obstruct the reacting atoms
  if (box3d) await setCursorImmediate(cdp, box3d.left + 32, box3d.top + 32);

  // Press mouse on 3D canvas for subtle continuous camera orbit (~45px total horizontal drift)
  if (box3d) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box3d.cx, y: box3d.cy, button: 'left', clickCount: 1 });
  }
  for (let k = 0; k < trajSteps; k++) {
    const targetF = maxFrame > 0 ? Math.round((k / (trajSteps - 1)) * maxFrame) : 0;
    await cdp.evalVal(`(() => {
      const sl = document.querySelector('[data-dock-slot="right1"] input[type="range"]');
      if (sl) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(sl, String(${targetF}));
        sl.dispatchEvent(new Event('input', { bubbles: true }));
        sl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    if (box3d && k > 0) {
      const dx = Math.round((k / (trajSteps - 1)) * 46);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box3d.cx + dx, y: box3d.cy - Math.round(Math.sin((k / trajSteps) * Math.PI) * 6), button: 'left', buttons: 1 });
    }
    await waitFramesAndMs(cdp, 65);
    sizes.push(await snap());
  }
  if (box3d) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box3d.cx + 46, y: box3d.cy, button: 'left', clickCount: 1 });
  }
  const finalSliderVal = await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] input[type="range"]')?.value || null`);
  const uniqueSizes = new Set(sizes).size;
  console.log(`  [3d stepped] maxFrame=${maxFrame}, finalVal=${finalSliderVal}, trajFrames=${trajSteps}, uniqueByteSizes=${uniqueSizes}`);

  // Phase C (frames 90..119, 1.00s): switch to 单分子 -> 极性 ESP surface -> smooth gentle rotation
  const singlePos = await cdp.evalVal(`(() => {
    const root = document.querySelector('[aria-label="3D 视图模式"]');
    const btn = Array.from(root?.querySelectorAll('button') || []).find(b => (b.textContent || '').trim() === '单分子');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  const espPos = await cdp.evalVal(`(() => {
    const root = document.querySelector('[data-dock-slot="right1"]');
    const btn = Array.from(root?.querySelectorAll('button') || []).find(b => (b.textContent || '').trim() === '极性');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);

  const curC0 = await cdp.evalVal(`window.__cbCursorPos || { x: 1000, y: 300 }`);
  // Frames 90..95: glide to 单分子 and click at frame 95
  for (let i = 0; i < 6; i++) {
    if (singlePos) {
      const t = 1 - Math.pow(1 - i / 5, 3);
      await setCursorImmediate(cdp, curC0.x + (singlePos.x - curC0.x) * t, curC0.y + (singlePos.y - curC0.y) * t);
    }
    if (i === 5) {
      await cdp.evalVal(`(() => {
        const root = document.querySelector('[aria-label="3D 视图模式"]');
        const btn = Array.from(root?.querySelectorAll('button') || []).find(b => (b.textContent || '').trim() === '单分子');
        if (btn) {
          const r = btn.getBoundingClientRect();
          window.__cbPulseAt?.(r.left + r.width / 2, r.top + r.height / 2);
          btn.click();
        }
      })()`);
      await sleep(360);
      await waitFramesAndMs(cdp, 60);
    }
    await snap();
  }

  // Frames 96..102: glide to 极性 and click at frame 102
  const curC1 = singlePos || curC0;
  for (let i = 0; i < 7; i++) {
    if (espPos) {
      const t = 1 - Math.pow(1 - i / 6, 3);
      await setCursorImmediate(cdp, curC1.x + (espPos.x - curC1.x) * t, curC1.y + (espPos.y - curC1.y) * t);
    }
    if (i === 6) {
      const espOk = await cdp.evalVal(`(() => {
        const root = document.querySelector('[data-dock-slot="right1"]');
        const btn = Array.from(root?.querySelectorAll('button') || []).find(b => (b.textContent || '').trim() === '极性');
        if (btn) {
          const r = btn.getBoundingClientRect();
          window.__cbPulseAt?.(r.left + r.width / 2, r.top + r.height / 2);
          btn.click();
          return true;
        }
        return false;
      })()`);
      console.log('  [esp surface]', espOk);
      await sleep(780);
      await waitFramesAndMs(cdp, 80);
    }
    await snap();
  }

  // Frames 103..119: smooth gentle ESP surface rotation (17 frames)
  if (box3d) {
    await setCursorImmediate(cdp, box3d.cx, box3d.cy);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box3d.cx, y: box3d.cy, button: 'left', clickCount: 1 });
  }
  const remain = Math.max(0, totalFrames - frameFiles.length);
  for (let r = 0; r < remain; r++) {
    if (box3d && r > 0) {
      const dx = Math.round(r * 2.5);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box3d.cx + dx, y: box3d.cy, button: 'left', buttons: 1 });
      await setCursorImmediate(cdp, box3d.cx + dx, box3d.cy);
    }
    await waitFramesAndMs(cdp, 55);
    await snap();
  }
  if (box3d) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box3d.cx + Math.round(remain * 2.5), y: box3d.cy, button: 'left', clickCount: 1 });
  }

  // Reset 3D surface to '无面' right after clip 04 so later scenes stay fast in software WebGL
  await clickText(cdp, '无面', { exact: true, scope: `document.querySelector('[data-dock-slot="right1"]')` });

  fs.writeFileSync(
    path.join(clipDir, 'manifest.json'),
    JSON.stringify({ clipId, durationSec, fps: FPS, rawCount: frameFiles.length, frameFiles }),
    'utf8'
  );
  console.log(`  [clip] ${clipId} — ${frameFiles.length} deterministic stepped frames -> ${totalFrames} @ ${FPS}fps`);
}

async function recordPredictionClip(cdp, clipId, queries, opts = {}) {
  const durationSec = opts.durationSec || 5.8;
  await closeAllOverlays(cdp);
  await setThemeQuick(cdp, '暖白');
  const tabClicked = await cdp.evalVal(`(() => {
    const b = document.querySelector('button[title*="新建画布标签页"], button[title*="New canvas tab"]');
    if (b) { b.click(); return true; }
    return false;
  })()`);
  await sleep(550);
  await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
  await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="reaction"]')?.click()`);
  if (opts.conditions) {
    await cdp.evalVal(`globalThis.__CARBENE_STORE__?.getState()?.setSandboxConditions?.(${JSON.stringify(opts.conditions)})`);
  }
  const imp = await cdp.evalVal(`(async () => {
    const st = globalThis.__CARBENE_STORE__?.getState();
    if (!st) return { ok: false, error: 'store missing' };
    const out = [];
    for (const q of ${JSON.stringify(queries)}) {
      try { await st.importByNameOrSmiles(q); out.push(q); } catch (e) { out.push('ERR:' + q + ':' + String(e)); }
      await new Promise(r => setTimeout(r, 260));
    }
    return { ok: true, imported: out };
  })()`);
  let count = 0;
  for (let w = 0; w < 60; w++) {
    count = await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length`);
    if (count >= queries.length) break;
    await sleep(100);
  }
  const titles = await cdp.evalVal(`Array.from(document.querySelectorAll('main div.cursor-grab')).map(el => (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 42))`);
  console.log(`  [${clipId} setup]`, JSON.stringify({ tabClicked, imp, count, titles }));
  if (count !== queries.length) throw new Error(`${clipId} expected ${queries.length} reactant cards, got ${count}: ${JSON.stringify(titles)}`);
  await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(220);
  await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('适应画布'))?.click()`);
  await sleep(450);
  await setCursorImmediate(cdp, 260, 420);
  await recordClip(cdp, clipId, durationSec, async (ctx) => {
    await ctx.waitUntilVirtual(120);
    for (let i = 0; i < queries.length; i++) {
      const clicked = await glideAndClickFn(cdp, `
        const btns = Array.from(document.querySelectorAll('main button[title*="多选加入反应推演"]'));
        return btns[${i}] || null;
      `, { ms: 150, hoverPause: 30 });
      console.log(`  [${clipId} select ${i}]`, clicked);
      await ctx.waitUntilVirtual(400 + i * 250);
    }
    const clickAt = 400 + queries.length * 250 + 150;
    await ctx.waitUntilVirtual(clickAt);
    const predOk = await glideAndClickText(cdp, '自动推演', { scope: `document.querySelector('main')`, ms: 180, hoverPause: 40 });
    console.log(`  [${clipId} auto predict]`, predOk);
    const resultAt = clickAt + 2300;
    await ctx.waitUntilVirtual(resultAt);
    const summary = await cdp.evalVal(`(() => {
      const nodes = Array.from(document.querySelectorAll('main div.cursor-grab')).map(n => (n.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 36));
      const hasWriteAll = Array.from(document.querySelectorAll('button')).some(b => b.offsetParent !== null && (b.textContent || '').includes('写入全套产物'));
      const dialog = document.querySelector('[role="dialog"]')?.textContent || '';
      return { count: nodes.length, nodes, hasWriteAll, dialogHead: dialog.slice(0, 160) };
    })()`);
    console.log(`  [${clipId} result]`, JSON.stringify(summary));
    if (summary.hasWriteAll) {
      const writeOk = await glideAndClickText(cdp, '写入全套产物', { ms: 220, hoverPause: 60 });
      console.log(`  [${clipId} write all]`, writeOk);
    }
    await ctx.waitUntilVirtual(Math.max(resultAt + 1100, durationSec * 1000 - 850));
    try {
      await glideAndClickSelector(cdp, '[data-dock-slot="right1"] [data-slot-tab="reaction"]', { ms: 180, hoverPause: 40 });
    } catch {}
    await cdp.evalVal(`document.querySelector('button[title*="适应全部卡片到视口居中"]')?.click()`);
    await ctx.waitUntilVirtual(durationSec * 1000 - 100);
  });
  await cdp.evalVal(`document.querySelector('button[title*="适应全部卡片到视口居中"]')?.click()`);
  await sleep(400);
}

async function captureAllClips(edgeBin) {
  const { server, port } = await startStaticServer(distDir);
  const debugPort = 9280 + Math.floor(Math.random() * 400);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-v3-cap-'));
  console.log(`Launching Edge CDP (${VW}×${VH}) for v3 cursor-guided live capture...`);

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
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
    await sleep(3400);
    await injectCursorAndRippleHelper(cdp);

    // Prepare clean flagship workspace in multi-col warm-white mode
    await ensureFlagship(cdp);
    await setThemeQuick(cdp, '暖白');
    await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('多栏'))?.click()`);
    await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="health_check"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="geom_data"]')?.click()`);
    await sleep(600);

    // --- 01: Brief topbar search + Hero bottom-left 「+ 添加物质」 offline 567k library ---
    if (shouldCapture('01_kb_quick_add')) {
      await closeAllOverlays(cdp);
      await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('适应画布'))?.click()`);
      await sleep(400);
      await setCursorImmediate(cdp, 620, 420);
      await recordClip(cdp, '01_kb_quick_add', 6.69, async (ctx) => {
        // Brief topbar quick search pass (<= 1.3s)
        await glideAndClickSelector(cdp, 'header input[type="text"], header input:not([type])', { ms: 200, hoverPause: 25 });
        await cdp.evalVal(`(() => {
          const inp = document.querySelector('header input[type="text"], header input:not([type])');
          if (!inp) return;
          inp.focus();
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          setter?.call(inp, '阿司匹林');
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await ctx.waitUntilVirtual(1250);
        await cdp.evalVal(`(() => {
          const inp = document.querySelector('header input[type="text"], header input:not([type])');
          if (inp) {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
            setter?.call(inp, '');
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.blur();
          }
          document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        })()`);

        // Hero showcase: cursor glides down to bottom-left 「添加物质」 button and opens QuickAddSubstanceModal
        const openedAdd = await glideAndClickFn(cdp, `
          return Array.from(document.querySelectorAll('button')).find(b => {
            if (b.offsetParent === null) return false;
            const r = b.getBoundingClientRect();
            return r.top > window.innerHeight * 0.65 && r.left < 400 && (b.textContent || '').includes('添加物质');
          }) || null;
        `, { ms: 260, hoverPause: 50 });
        console.log('  [01 quick add open]', openedAdd);
        await waitForSelector(cdp, '[role="dialog"] input[placeholder*="搜索中文"]', 1500);
        await sleep(750); // Let viewer appreciate full 5×20 library grid, 4 domains, 7 roles, Chinese phases

        // Focus modal search input and type 咖啡因
        await glideAndClickSelector(cdp, '[role="dialog"] input[placeholder*="搜索中文"]', { ms: 180, hoverPause: 30 });
        await cdp.evalVal(`(() => {
          const inp = document.querySelector('[role="dialog"] input[placeholder*="搜索中文"]');
          if (!inp) return;
          inp.focus();
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          setter?.call(inp, '咖啡因');
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await waitForButtonText(cdp, '加入', { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1200 });
        await sleep(650);

        // Click first 「+ 加入」 button inside the modal!
        const addedOk = await glideAndClickFn(cdp, `
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return null;
          return Array.from(dlg.querySelectorAll('button')).find(b => {
            if (b.offsetParent === null) return false;
            const t = (b.textContent || '').trim();
            return t === '加入' || t.endsWith('+ 加入') || t.includes('加入画布');
          }) || null;
        `, { ms: 220, hoverPause: 60 });
        console.log('  [01 quick add import]', addedOk);
        await ctx.waitUntilVirtual(6100);
        await closeAllOverlays(cdp);
      });
    }

    // --- 02: HERO FEATURE — Auto Reaction Prediction (溴乙烷 + 氢氧化钠 -> 乙醇 + 溴化钠) ---
    if (shouldCapture('02_auto_predict')) {
      await closeAllOverlays(cdp);
      // Open a clean new canvas tab off-camera while keeping Tab 1 (Flagship) intact
      const tabBefore = await cdp.evalVal(`document.querySelectorAll('button[title="新建画布标签页 (Alt+N)"]').length`);
      await cdp.evalVal(`document.querySelector('button[title*="新建画布标签页"], button[title*="New canvas tab"]')?.click()`);
      await sleep(450);
      await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="reaction"]')?.click()`);

      const imp1 = await importSubstanceBySearch(cdp, '溴乙烷', 'Bromoethane');
      let countAfter1 = 0;
      for (let w = 0; w < 40; w++) {
        countAfter1 = await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length`);
        if (countAfter1 >= 1) break;
        await sleep(100);
      }

      // Single import for 氢氧化钠 and wait generously (up to 5000ms) for React + kernel opt mount
      let imp2 = await importSubstanceBySearch(cdp, '氢氧化钠', 'Sodium hydroxide');
      let countAfter2 = 0;
      for (let w = 0; w < 50; w++) {
        countAfter2 = await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length`);
        if (countAfter2 >= 2) break;
        await sleep(100);
      }
      if (countAfter2 < 2) {
        imp2 = await importSubstanceBySearch(cdp, '氢氧化钠', 'Sodium hydroxide');
        for (let w = 0; w < 50; w++) {
          countAfter2 = await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length`);
          if (countAfter2 >= 2) break;
          await sleep(100);
        }
      }
      // If somehow duplicated (>2), delete extra duplicate cards via their trash button
      let guard = 0;
      while (countAfter2 > 2 && guard++ < 5) {
        await cdp.evalVal(`(() => {
          const cards = Array.from(document.querySelectorAll('main div.cursor-grab'));
          const seen = new Set();
          for (let i = cards.length - 1; i >= 0; i--) {
            const c = cards[i];
            const txt = (c.textContent || '');
            const key = txt.includes('氢氧化钠') ? 'NaOH' : txt.includes('溴乙烷') ? 'EtBr' : txt.slice(0, 12);
            if (seen.has(key)) {
              const del = Array.from(c.querySelectorAll('button')).find(b => (b.title || '').includes('删除'));
              del?.click();
              break;
            }
            seen.add(key);
          }
        })()`);
        await sleep(250);
        countAfter2 = await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length`);
      }

      const setupNames = await cdp.evalVal(`Array.from(document.querySelectorAll('main div.cursor-grab')).map(el => (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 24))`);
      console.log('  [02 reactants]', JSON.stringify({ tabBefore, imp1, imp2, countAfter1, exactCount: countAfter2, setupNames }));
      if (countAfter2 !== 2) {
        throw new Error(`02_auto_predict setup expected exactly 2 reactant nodes, got ${countAfter2}: ${JSON.stringify(setupNames)}`);
      }
      if (!setupNames.some((n) => n.includes('溴乙烷')) || !setupNames.some((n) => n.includes('氢氧化钠'))) {
        throw new Error(`02_auto_predict setup missing expected reactants: ${JSON.stringify(setupNames)}`);
      }

      // Deselect and fit viewport cleanly
      await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      await sleep(250);
      await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('适应画布'))?.click()`);
      await sleep(450);
      const nodePos = await cdp.evalVal(`(() => {
        return Array.from(document.querySelectorAll('main div.cursor-grab')).map(el => {
          const r = el.getBoundingClientRect();
          return { text: (el.textContent || '').trim().slice(0, 20), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width) };
        });
      })()`);
      console.log('  [02 node positions before drag]', JSON.stringify(nodePos));
      if (nodePos.length >= 2 && Math.hypot(nodePos[1].x - nodePos[0].x, nodePos[1].y - nodePos[0].y) < 160) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: nodePos[1].x, y: nodePos[1].y, button: 'left', clickCount: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: nodePos[1].x + 260, y: nodePos[1].y, button: 'left', buttons: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: nodePos[1].x + 260, y: nodePos[1].y, button: 'left', clickCount: 1 });
        await sleep(300);
        await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('适应画布'))?.click()`);
        await sleep(350);
      }
      await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      await sleep(200);
      await setCursorImmediate(cdp, 260, 420);

      await recordClip(cdp, '02_auto_predict', 7.0, async (ctx) => {
        await ctx.waitUntilVirtual(120);
        // Multi-select card 1 checkbox
        const c1 = await glideAndClickFn(cdp, `
          const btns = Array.from(document.querySelectorAll('main button[title*="多选加入反应推演"]'));
          return btns[0] || null;
        `, { ms: 170, hoverPause: 30 });
        await ctx.waitUntilVirtual(380);
        // Multi-select card 2 checkbox
        const c2 = await glideAndClickFn(cdp, `
          const btns = Array.from(document.querySelectorAll('main button[title*="多选加入反应推演"]'));
          return btns[1] || null;
        `, { ms: 170, hoverPause: 30 });
        console.log('  [02 multi-select]', { c1, c2 });
        await ctx.waitUntilVirtual(760);

        // Click HERO button 「自动推演」 on floating selection bar!
        const predOk = await glideAndClickText(cdp, '自动推演', { scope: `document.querySelector('main')`, ms: 190, hoverPause: 45 });
        console.log('  [02 auto predict click]', predOk);
        await ctx.waitUntilVirtual(3200);

        // Log predicted products & report text
        const reportSummary = await cdp.evalVal(`(() => {
          const right = document.querySelector('[data-dock-slot="right1"]');
          const nodes = Array.from(document.querySelectorAll('main div.cursor-grab')).map(n => (n.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 24));
          const hasWriteAll = Array.from(document.querySelectorAll('button')).some(b => b.offsetParent !== null && (b.textContent || '').includes('写入全套产物'));
          return { nodeCount: nodes.length, nodes, hasWriteAll, reportHead: (right?.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 200) };
        })()`);
        console.log('  [02 predict result]', JSON.stringify(reportSummary));

        // If 「写入全套产物」 button is present, click it visibly!
        if (reportSummary.hasWriteAll) {
          const writeOk = await glideAndClickText(cdp, '写入全套产物', { ms: 240, hoverPause: 70 });
          console.log('  [02 write all]', writeOk);
        }

        // Let viewer enjoy products + live 3D SN2 TS‡ for ~1.1s, then click 「反应」 tab to reveal ΔG / ΔG‡ / 机理 report!
        await ctx.waitUntilVirtual(4500);
        await glideAndClickSelector(cdp, '[data-dock-slot="right1"] [data-slot-tab="reaction"]', { ms: 220, hoverPause: 50 });
        await sleep(320);
        const barrierOk = await glideAndClickText(cdp, '能垒曲线', { scope: `document.querySelector('[data-dock-slot="right1"]')`, ms: 200, hoverPause: 50 });
        console.log('  [02 barrier tab]', barrierOk);
        await ctx.waitUntilVirtual(6100);
      });

      // Switch back to Tab 1 (Flagship canvas) for scenes 03-10
      await cdp.evalVal(`(() => {
        const tabs = Array.from(document.querySelectorAll('[data-tab-id], [role="tab"]'));
        if (tabs.length > 0) { tabs[0].click(); return; }
        const flagTab = Array.from(document.querySelectorAll('div, button')).find(el => {
          const r = el.getBoundingClientRect();
          return r.top >= 36 && r.top <= 95 && r.left < 220 && ((el.textContent || '').includes('教学') || (el.textContent || '').includes('旗舰'));
        });
        flagTab?.click();
      })()`);
      await sleep(550);
      await ensureFlagship(cdp);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
      await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('适应画布'))?.click()`);
      await sleep(400);
    }

    // --- 03: Visible double-click into 2D Node Editor (全部补齐氢 -> 规范化) -> 3D 立体 ---
    if (shouldCapture('03_editor_2d_3d')) {
      await closeAllOverlays(cdp);
      await setCursorImmediate(cdp, 360, 320);
      await recordClip(cdp, '03_editor_2d_3d', 4.74, async (ctx) => {
        await ctx.waitUntilVirtual(150);
        const opened2d = await glideAndClickFn(cdp, `
          const nodes = Array.from(document.querySelectorAll('main div.cursor-grab'));
          return nodes.find(n => (n.textContent || '').includes('丁烯') || (n.textContent || '').includes('环己烯')) || nodes[0] || null;
        `, { ms: 280, hoverPause: 80, dblclick: true });
        console.log('  [03 open 2d]', opened2d);
        await ctx.waitUntilVirtual(1250);
        await glideAndClickText(cdp, '全部补齐氢', { ms: 240, hoverPause: 60 });
        await ctx.waitUntilVirtual(2050);
        await glideAndClickText(cdp, '规范化', { ms: 220, hoverPause: 60 });
        await ctx.waitUntilVirtual(2850);
        const sw3d = await glideAndClickText(cdp, '3D 立体', { ms: 240, hoverPause: 70 });
        console.log('  [03 editor 3d switch]', sw3d);
        await ctx.waitUntilVirtual(4150);
        await glideAndClickText(cdp, '完成并返回画布', { ms: 240, hoverPause: 60 });
      });
    }

    // --- 04: Silky 30fps Stepped 3D Reaction Trajectory + ESP Polarity Surface ---
    if (shouldCapture('04_3d_traj_smooth')) {
      await exitEditorIfNeeded(cdp);
      await closeAllOverlays(cdp);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
      await sleep(450);
      await recordStepped3DTrajectory(cdp, '04_3d_traj_smooth', 4.0);
    }

    // --- 05: Visible Toolbox -> Macro Lab opening + Live Play + T(t) Curve ---
    if (shouldCapture('05_macro_lab')) {
      await closeAllOverlays(cdp);
      await setCursorImmediate(cdp, 900, 380);
      await recordClip(cdp, '05_macro_lab', 6.7, async (ctx) => {
        await ctx.waitUntilVirtual(150);
        const tb = await glideAndClickText(cdp, '工具箱', { exact: true, scope: `document.querySelector('header')`, ms: 240, hoverPause: 50 });
        await ctx.waitUntilVirtual(680);
        const macroOpen = await glideAndClickText(cdp, '宏观实验', { ms: 220, hoverPause: 60 });
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        console.log('  [05 macro open]', { tb, macroOpen });
        await ctx.waitUntilVirtual(1750);

        const played = await glideAndClickText(cdp, '播放', { exact: true, scope: 'document', ms: 260, hoverPause: 70 });
        await ctx.waitUntilVirtual(4200);
        const macroState = await cdp.evalVal(`(() => {
          const txt = (document.body.innerText || '').replace(/\\s+/g, ' ');
          const mConv = txt.match(/转化率\\s*\\/\\s*理论收率[^%]{0,20}%/);
          const mTime = txt.match(/t\\s*=\\s*[0-9.]+\\s*(?:ms|s|min|h)/i);
          const pauseBtn = Array.from(document.querySelectorAll('button')).some(b => b.offsetParent !== null && (b.textContent || '').trim() === '暂停');
          return { pauseBtn, time: mTime?.[0] || null, conv: mConv?.[0] || null };
        })()`);
        console.log('  [05 macro check]', JSON.stringify({ played, ...macroState }));
        await ctx.waitUntilVirtual(4850);
        const switched = await glideAndClickText(cdp, '温度 T(t)', { exact: false, scope: 'document', ms: 240, hoverPause: 70 });
        console.log('  [05 macro thermo tab]', switched);
      });
    }

    // --- 06: Real-Substrate Mechanism Steps + Visible bottom-left 「百科图谱」 opening ---
    if (shouldCapture('06_mech_atlas')) {
      await closeAllOverlays(cdp);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="reaction"]')?.click()`);
      await sleep(350);
      await clickText(cdp, '详情', { exact: true, scope: `document.querySelector('main')` });
      await sleep(500);
      await cdp.evalVal(`(() => {
        const pane = document.querySelector('[data-dock-slot="right1"]');
        const mech = Array.from(pane?.querySelectorAll('*') || []).find(el => (el.textContent || '').trim().startsWith('实时机理'));
        mech?.scrollIntoView({ block: 'start' });
      })()`);
      await sleep(250);
      await setCursorImmediate(cdp, 1100, 420);
      await recordClip(cdp, '06_mech_atlas', 4.54, async (ctx) => {
        await ctx.waitUntilVirtual(150);
        await glideAndClickText(cdp, '第1步', { scope: `document.querySelector('[data-dock-slot="right1"]')`, ms: 220, hoverPause: 60 });
        await ctx.waitUntilVirtual(1150);
        await glideAndClickText(cdp, '第 2 步', { scope: `document.querySelector('[data-dock-slot="right1"]')`, ms: 220, hoverPause: 60 });
        await ctx.waitUntilVirtual(2050);
        await glideAndClickText(cdp, '百科图谱', { scope: 'document', ms: 340, hoverPause: 70 });
        await ctx.waitUntilVirtual(3050);
        const atlasOk = await glideAndClickText(cdp, '机理图谱', { scope: `document.querySelector('[role="dialog"]')`, ms: 240, hoverPause: 70 });
        console.log('  [06 atlas switch]', atlasOk);
      });
    }

    // --- 07: Bromobenzene (C6H5Br) — Visible Toolbox -> 异构与共振 -> 构造异构 (50 isomers) ---
    if (shouldCapture('07_isomer_c6h5br')) {
      await closeAllOverlays(cdp);
      const pickedBromo = await importSubstanceBySearch(cdp, '溴苯', 'Bromobenzene');
      console.log('  [07 bromobenzene select]', JSON.stringify(pickedBromo));
      // IMPORTANT: do NOT press Escape here because it deselects Bromobenzene!
      await setCursorImmediate(cdp, 860, 420);
      await recordClip(cdp, '07_isomer_c6h5br', 4.5, async (ctx) => {
        await glideAndClickText(cdp, '工具箱', { exact: true, scope: `document.querySelector('header')`, ms: 180, hoverPause: 35 });
        await waitForButtonText(cdp, '异构与共振', { timeoutMs: 1200 });
        await glideAndClickText(cdp, '异构与共振', { ms: 170, hoverPause: 40 });
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        await waitForButtonText(cdp, '构造异构', { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1500 });
        const tabOk = await glideAndClickText(cdp, '构造异构', { scope: `document.querySelector('[role="dialog"]')`, ms: 170, hoverPause: 40 });
        await sleep(750);
        const isoCount = await cdp.evalVal(`(document.querySelector('[role="dialog"]')?.textContent || '').slice(0, 280)`);
        console.log('  [07 isomer check]', JSON.stringify({ tabOk }), isoCount.replace(/\s+/g, ' '));
        for (let i = 1; i <= 12; i++) {
          await sleep(110);
          const y = Math.round((i / 12) * 720);
          await cdp.evalVal(`(() => {
            const dlg = document.querySelector('[role="dialog"]');
            if (!dlg) return;
            const sc = [dlg, ...Array.from(dlg.querySelectorAll('*'))].find(el => el.scrollHeight > el.clientHeight + 80);
            if (sc) sc.scrollTop = ${y};
          })()`);
        }
        await ctx.waitUntilVirtual(4300);
      });
    }

    // --- 02b: Real Live Stereo (M) + 3D Aromatic Pi + Condensed Formula + Stroke Slider ---
    if (shouldCapture('02b_stereo_pi_live')) {
      await closeAllOverlays(cdp);
      await ensureSlots(cdp, ['多功能查看器']);
      await cdp.evalVal(`(() => {
        const st = globalThis.__CARBENE_STORE__?.getState();
        st?.clearCanvas?.();
        if (st && !st.showDelocalizedPi) st.toggleDelocalizedPi();
        if (st && !st.showCipLabels) st.toggleCipLabels();
      })()`);
      await sleep(350);
      await cdp.evalVal(`(async () => {
        const st = globalThis.__CARBENE_STORE__?.getState();
        await st.importByNameOrSmiles('c1ccc2c(c1)ccc3c2c4c(cc3)ccc5c4c6ccccc6cc5');
      })()`);
      await sleep(900);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
      await cdp.evalVal(`document.querySelector('button[title*="适应全部卡片到视口居中"]')?.click()`);
      await sleep(700);
      await setCursorImmediate(cdp, 620, 420);
      await recordClip(cdp, '02b_stereo_pi_live', 7.2, async (ctx) => {
        await ctx.waitUntilVirtual(800);
        // Open bottom-left 绘图参数 menu to show thickness multiplier & stereo/pi toggles
        await glideAndClickText(cdp, '绘图参数', { scope: 'document', ms: 260, hoverPause: 60 });
        await ctx.waitUntilVirtual(2600);
        // Close 绘图参数 menu
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        await ctx.waitUntilVirtual(3200);
        // Import condensed formula CH₂CH=CHCH=CHCH=CH₂⁺ live to canvas
        await cdp.evalVal(`(async () => {
          const st = globalThis.__CARBENE_STORE__?.getState();
          await st.importByNameOrSmiles('CH₂CH=CHCH=CHCH=CH₂⁺');
        })()`);
        await sleep(700);
        await cdp.evalVal(`document.querySelector('button[title*="适应全部卡片到视口居中"]')?.click()`);
        await ctx.waitUntilVirtual(6900);
      });
    }

    // --- 08a: Visible Toolbox -> Nuclear Chemistry Lab (²²⁶Ra + Segrè Nuclide Chart) ---
    if (shouldCapture('08a_nuclear')) {
      await closeAllOverlays(cdp);
      await setCursorImmediate(cdp, 880, 380);
      await recordClip(cdp, '08a_nuclear', 4.5, async (ctx) => {
        await glideAndClickText(cdp, '工具箱', { exact: true, scope: `document.querySelector('header')`, ms: 160, hoverPause: 35 });
        await waitForButtonText(cdp, '核化学', { timeoutMs: 1200 });
        await glideAndClickText(cdp, '核化学', { ms: 150, hoverPause: 35 });
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        await waitForButtonText(cdp, '核素图与结合能曲线', { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1500 });
        const raOk = await glideAndClickFn(cdp, `
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return null;
          return Array.from(dlg.querySelectorAll('button')).find(b => {
            if (b.offsetParent === null) return false;
            const t = (b.textContent || '').trim();
            return (t.includes('226') || t.includes('²²⁶')) && t.includes('Ra');
          }) || null;
        `, { ms: 160, hoverPause: 40 });
        await sleep(450);
        const segreOk = await glideAndClickText(cdp, '核素图与结合能曲线', { scope: `document.querySelector('[role="dialog"]')`, ms: 180, hoverPause: 40 });
        console.log('  [08a nuclear]', JSON.stringify({ raOk, segreOk }));
        await ctx.waitUntilVirtual(4300);
      });
    }

    // --- 08a2: Live ¹⁹²Ir Decay Chain -> Write to Canvas + Subatomic 3D Particle ---
    if (shouldCapture('08a2_nuclear_canvas_live')) {
      await closeAllOverlays(cdp);
      await ensureSlots(cdp, ['多功能查看器']);
      await cdp.evalVal(`globalThis.__CARBENE_STORE__?.getState()?.clearCanvas?.()`);
      await cdp.evalVal(`globalThis.__CARBENE_STORE__?.getState()?.openNuclearModal?.(null)`);
      await sleep(550);
      await setCursorImmediate(cdp, 680, 360);
      await recordClip(cdp, '08a2_nuclear_canvas_live', 7.0, async (ctx) => {
        await ctx.waitUntilVirtual(300);
        // Click ¹⁹²Ir button inside nuclear modal
        await glideAndClickFn(cdp, `
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return null;
          return Array.from(dlg.querySelectorAll('button')).find(b => b.offsetParent !== null && (b.textContent || '').includes('¹⁹²Ir')) || null;
        `, { ms: 220, hoverPause: 60 });
        await sleep(500);
        // Click 写入画布 / 一键写入画布
        await glideAndClickFn(cdp, `
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return null;
          return Array.from(dlg.querySelectorAll('button')).find(b => b.offsetParent !== null && (b.textContent || '').includes('写入画布')) || null;
        `, { ms: 240, hoverPause: 60 });
        await sleep(900);
        await cdp.evalVal(`document.querySelector('button[title*="适应全部卡片到视口居中"]')?.click()`);
        await sleep(500);
        // Click γ or e⁻ card on canvas to show clean subatomic 3D sphere in right1
        await cdp.evalVal(`(() => {
          const st = globalThis.__CARBENE_STORE__?.getState();
          const nodes = st?.doc?.nodes || [];
          const gamma = nodes.find(n => (n.title || '').includes('γ') || (n.title || '').includes('光子')) || nodes[nodes.length - 1];
          if (gamma) st.setActiveNode?.(gamma.id);
        })()`);
        await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
        await ctx.waitUntilVirtual(6800);
      });
    }

    // --- 08b: Visible Toolbox -> Periodic Table (118 elements electronegativity heatmap) ---
    if (shouldCapture('08b_periodic')) {
      await closeAllOverlays(cdp);
      await setCursorImmediate(cdp, 880, 380);
      await recordClip(cdp, '08b_periodic', 4.5, async (ctx) => {
        const tbOk = await glideAndClickText(cdp, '工具箱', { exact: true, scope: `document.querySelector('header')`, ms: 160, hoverPause: 35 });
        await waitForButtonText(cdp, '元素周期表', { timeoutMs: 1200 });
        const ptOk = await glideAndClickFn(cdp, `
          return Array.from(document.querySelectorAll('.cb-bauhaus-card button, body button')).find(b => b.offsetParent !== null && (b.textContent || '').includes('元素周期表')) || null;
        `, { ms: 160, hoverPause: 35 });
        await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
        await waitForButtonText(cdp, '电负性', { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1600 });
        const enOk = await glideAndClickText(cdp, '电负性', { scope: `document.querySelector('[role="dialog"]')`, ms: 180, hoverPause: 40 });
        await sleep(400);
        // Click Cr(24) to show orbital detail
        await glideAndClickFn(cdp, `
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return null;
          return Array.from(dlg.querySelectorAll('button')).find(b => /\\bCr\\b/.test(b.textContent || '') && (b.textContent || '').includes('24')) || null;
        `, { ms: 220, hoverPause: 50 });
        console.log('  [08b periodic]', JSON.stringify({ tbOk, ptOk, enOk }));
        await ctx.waitUntilVirtual(4300);
      });
    }

    // --- 09b: Live 6-Tab Illustrated Manual Tour ---
    if (shouldCapture('09b_manual_live')) {
      await closeAllOverlays(cdp);
      await ensureFlagship(cdp);
      await sleep(300);
      await setCursorImmediate(cdp, 360, 840);
      await recordClip(cdp, '09b_manual_live', 6.4, async (ctx) => {
        await ctx.waitUntilVirtual(200);
        await glideAndClickFn(cdp, `
          return Array.from(document.querySelectorAll('button')).find(b => b.offsetParent !== null && ((b.title || '').includes('说明文档') || (b.textContent || '').trim() === '说明文档')) || null;
        `, { ms: 240, hoverPause: 50 });
        await sleep(500);
        await glideAndClickText(cdp, '2. 图面显示与渲染规则', { scope: `document.querySelector('[role="dialog"]')`, ms: 240, hoverPause: 60 });
        await ctx.waitUntilVirtual(3200);
        await glideAndClickText(cdp, '4. 专业实验室与核化学', { scope: `document.querySelector('[role="dialog"]')`, ms: 240, hoverPause: 60 });
        await ctx.waitUntilVirtual(4800);
        await glideAndClickText(cdp, '6. 快捷键速查', { scope: `document.querySelector('[role="dialog"]')`, ms: 220, hoverPause: 60 });
        await ctx.waitUntilVirtual(6200);
      });
    }

    // --- 09: Right1 Spectra + Bottom ELN + Right2 Task/AI/Health Tour ---
    if (shouldCapture('09_spectra_eln_ai')) {
      await closeAllOverlays(cdp);
      await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="compute_card"]')?.click()`);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="geom_data"]')?.click()`);
      await sleep(450);
      await setCursorImmediate(cdp, 980, 320);
      await recordClip(cdp, '09_spectra_eln_ai', 4.42, async (ctx) => {
        await ctx.waitUntilVirtual(120);
        await glideAndClickSelector(cdp, '[data-dock-slot="right1"] [data-slot-tab="spec"]', { ms: 200, hoverPause: 40 });
        await ctx.waitUntilVirtual(680);
        await glideAndClickText(cdp, '四谱总览', { scope: `document.querySelector('[data-dock-slot="right1"]')`, ms: 180, hoverPause: 40 });
        await ctx.waitUntilVirtual(1280);
        await glideAndClickSelector(cdp, '[data-dock-slot="bottom1"] [data-slot-tab="stoich"]', { ms: 240, hoverPause: 50 });
        await ctx.waitUntilVirtual(2050);
        await glideAndClickText(cdp, '¹H NMR', { scope: `document.querySelector('[data-dock-slot="right1"]')`, ms: 200, hoverPause: 40 });
        await ctx.waitUntilVirtual(2700);
        await glideAndClickSelector(cdp, '[data-dock-slot="right2"] [data-slot-tab="copilot"]', { ms: 220, hoverPause: 50 });
        await ctx.waitUntilVirtual(3550);
        await glideAndClickSelector(cdp, '[data-dock-slot="right2"] [data-slot-tab="health_check"]', { ms: 180, hoverPause: 50 });
      });
    }

    // --- 10: Single/Multi Adaptive Zero-Gap Drag + Visible Settings -> Dark Theme ---
    if (shouldCapture('10_layout_dark')) {
      await closeAllOverlays(cdp);
      await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('多栏'))?.click()`);
      await sleep(250);
      await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="health_check"]')?.click()`);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="geom_data"]')?.click()`);
      await sleep(450);
      await setCursorImmediate(cdp, 1180, 260);
      await recordClip(cdp, '10_layout_dark', 5.0, async (ctx) => {
        await glideAndClickTitle(cdp, '单栏', { ms: 140, hoverPause: 30 });
        await sleep(220);
        const handle = await cdp.evalVal(`(() => {
          const h = Array.from(document.querySelectorAll('aside.cb-dock-side-shell > div')).find(d => (d.title || '').includes('左右拖动调整单栏宽度'));
          if (!h) return null;
          const r = h.getBoundingClientRect();
          return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
        })()`);
        if (handle) {
          await glideCursorTo(cdp, handle.x, handle.y, 120);
          await cdp.evalVal(`window.__cbCursorPress?.(true)`);
          await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: handle.x, y: handle.y, button: 'left', clickCount: 1 });
          for (let i = 1; i <= 6; i++) {
            const nx = handle.x - Math.round((i / 6) * 190);
            await sleep(60);
            await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: nx, y: handle.y, button: 'left', buttons: 1 });
            await setCursorImmediate(cdp, nx, handle.y);
          }
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: handle.x - 190, y: handle.y, button: 'left', clickCount: 1 });
          await cdp.evalVal(`window.__cbCursorPress?.(false)`);
        }
        await sleep(160);
        // Visibly open Settings and click 暗夜
        await glideAndClickText(cdp, '设置', { exact: true, scope: `document.querySelector('header')`, ms: 140, hoverPause: 30 });
        await waitForButtonText(cdp, '暗夜', { scope: `document.querySelector('[role="dialog"]')`, timeoutMs: 1200 });
        await glideAndClickText(cdp, '暗夜', { scope: `document.querySelector('[role="dialog"]')`, ms: 130, hoverPause: 30 });
        for (let w = 0; w < 12; w++) {
          const mode = await cdp.evalVal(`document.documentElement.getAttribute('data-theme-mode')`);
          if (mode === 'dark') break;
          await sleep(70);
        }
        await sleep(120);
        await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
        const darkModeNow = await cdp.evalVal(`document.documentElement.getAttribute('data-theme-mode')`);
        console.log('  [10 dark snap mode]', darkModeNow);
        await ctx.waitUntilVirtual(4850);
      });
    }
    // --- 02c/02d/02e: 多类自动反应推演（芳香溴代 / 烯烃加成 / 酯化）---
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
    edgeProc.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

function buildPromoPlayerHtml(cfg, clipManifests) {
  const embedded = JSON.stringify({ config: cfg, manifests: clipManifests });
  const audioFile = cfg.audio?.file ? `./${cfg.audio.file}` : '';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${cfg.title}</title>
<style>
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-Regular.woff2') format('woff2');
    font-weight: 400;
  }
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-SemiBold.woff2') format('woff2');
    font-weight: 600 800;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: #0F0F0E; color: #F5F5F0;
    font-family: 'Sarasa UI SC', 'Microsoft YaHei', sans-serif;
    min-height: 100vh; display: flex; flex-direction: column;
    align-items: center; justify-content: center; padding: 20px; gap: 14px;
  }
  .stage-wrap {
    width: min(1280px, 96vw); aspect-ratio: 16 / 9;
    border: 1px solid #2A2A28; background: #0A0A0A;
    box-shadow: 0 24px 60px rgba(0,0,0,0.55);
  }
  canvas { width: 100%; height: 100%; display: block; }
  .controls {
    width: min(1280px, 96vw); display: flex; align-items: center; gap: 10px;
    background: #181715; border: 1px solid #302E2A; padding: 10px 14px; font-size: 13px;
  }
  button { background: #FFFFFF; color: #181715; border: none; padding: 6px 14px; font-weight: 700; font-family: inherit; cursor: pointer; }
  input[type=range] { flex: 1; accent-color: #C8231B; }
  .meta { font-variant-numeric: tabular-nums; color: #B5B0A6; min-width: 112px; text-align: right; }
</style>
</head>
<body>
  <div class="stage-wrap"><canvas id="stage" width="1920" height="1080"></canvas></div>
  <div class="controls">
    <button id="playBtn">播放</button>
    <button id="restartBtn">重播</button>
    <input id="scrub" type="range" min="0" max="1000" value="0" />
    <span class="meta" id="timeLabel">0.0 / 0.0 s</span>
  </div>
  ${audioFile ? `<audio id="bgm" src="${audioFile}" preload="auto"></audio>` : ''}
<script>
const DATA = ${embedded};
const CFG = DATA.config;
const MANIFESTS = DATA.manifests;
const W = 1920, H = 1080;
const FR = CFG.frameRect || { x: 80, y: 118, w: 1760, h: 920 };
const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const playBtn = document.getElementById('playBtn');
const restartBtn = document.getElementById('restartBtn');
const scrub = document.getElementById('scrub');
const timeLabel = document.getElementById('timeLabel');
const bgm = document.getElementById('bgm');

const timeline = [];
let totalSec = 0;
for (const s of CFG.scenes) {
  timeline.push({ ...s, start: totalSec, end: totalSec + s.durationSec });
  totalSec += s.durationSec;
}
const drops = (CFG.audio && CFG.audio.dropTimesSec) || [];

// Small LRU cache for live clip frames
const imgCache = new Map();
async function loadClipImage(clipId, file) {
  if (!file) return null;
  const key = clipId + '/' + file;
  if (imgCache.has(key)) {
    const im = imgCache.get(key);
    imgCache.delete(key);
    imgCache.set(key, im);
    return im;
  }
  const im = new Image();
  im.src = './clips/' + key;
  try { await im.decode(); } catch { return null; }
  imgCache.set(key, im);
  if (imgCache.size > 48) {
    const oldest = imgCache.keys().next().value;
    imgCache.delete(oldest);
  }
  return im;
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);

function drawGrid(dark) {
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.045)' : 'rgba(24,23,21,0.055)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
}

function drawCarbeneLogo(cx, cy, size, dark, progress = 1) {
  const s = size / 100;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.fillStyle = dark ? '#000000' : '#FFFFFF';
  ctx.fillRect(0, 0, 100, 100);
  ctx.strokeStyle = dark ? '#383834' : '#181715';
  ctx.lineWidth = 2.6;
  ctx.strokeRect(1.3, 1.3, 97.4, 97.4);

  const bondP = Math.min(1, progress / 0.65);
  ctx.strokeStyle = dark ? '#FFFFFF' : '#000000';
  ctx.lineWidth = 9;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  if (bondP > 0) {
    // Single continuous polyline so miter join forms a razor-clean 133.7° apex with zero protrusion
    ctx.moveTo(50 - 33.5 * bondP, 52.5 + 14.5 * bondP);
    ctx.lineTo(50, 52.5);
    ctx.lineTo(50 + 33.5 * bondP, 52.5 + 14.5 * bondP);
  }
  ctx.stroke();

  const dotP = Math.max(0, Math.min(1, (progress - 0.5) / 0.4));
  if (dotP > 0) {
    const r = 7.2 * easeOutCubic(dotP);
    ctx.fillStyle = '#FF0000';
    ctx.beginPath(); ctx.arc(37.5, 32, r, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(62.5, 32, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawPrologue(localT) {
  ctx.fillStyle = '#FAF9F6';
  ctx.fillRect(0, 0, W, H);
  drawGrid(false);

  const barE = easeOutQuint(Math.min(1, localT / 0.45));
  ctx.fillStyle = '#C8231B';
  ctx.fillRect(0, 0, 18 * barE, H);
  ctx.fillStyle = '#1446A0';
  ctx.fillRect(W - 18 * barE, 0, 18 * barE, H);

  const logoP = Math.min(1, Math.max(0, localT / 0.85));
  drawCarbeneLogo(W / 2, H / 2 - 126, 172, false, logoP);

  const t1 = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.45) / 0.5)));
  ctx.save();
  ctx.globalAlpha = t1;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#181715';
  ctx.font = '800 84px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('Carbene', W / 2 - 58, H / 2 + 54 + (1 - t1) * 14);

  ctx.fillStyle = '#181715';
  ctx.fillRect(W / 2 + 126, H / 2 - 4 + (1 - t1) * 14, 128, 46);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 26px "Sarasa UI SC", monospace';
  ctx.fillText(CFG.brand.version || 'v1.0.1', W / 2 + 190, H / 2 + 28 + (1 - t1) * 14);
  ctx.restore();

  const t2 = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.9) / 0.5)));
  ctx.save();
  ctx.globalAlpha = t2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#403E38';
  ctx.font = '600 34px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(CFG.brand.tagline, W / 2, H / 2 + 126 + (1 - t2) * 10);
  ctx.restore();
}

function drawMetrics(scene, localT) {
  const cards = CFG.metrics || [];
  const seg = scene.durationSec / Math.max(1, cards.length);
  const idx = Math.min(cards.length - 1, Math.floor(localT / seg));
  const subT = localT - idx * seg;
  const c = cards[idx];
  const dark = Boolean(c.dark);

  ctx.fillStyle = dark ? '#0F1115' : '#FAF9F6';
  ctx.fillRect(0, 0, W, H);
  drawGrid(dark);

  ctx.fillStyle = c.accent;
  ctx.fillRect(0, 0, 22, H);
  ctx.fillRect(0, 0, W * Math.min(1, localT / scene.durationSec), 6);

  const e = easeOutQuint(Math.min(1, subT / 0.34));
  ctx.save();
  ctx.translate(0, (1 - e) * 24);
  ctx.globalAlpha = e;
  ctx.textAlign = 'center';

  ctx.fillStyle = c.accent;
  ctx.font = '700 20px "Sarasa UI SC", monospace';
  ctx.fillText('CARBENE ' + (CFG.brand.version || 'v1.0.1') + '  ·  0' + (idx + 1) + ' / 0' + cards.length, W / 2, H / 2 - 148);

  ctx.fillStyle = dark ? '#FFFFFF' : '#181715';
  ctx.font = '800 132px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(c.value, W / 2, H / 2 + 6);

  ctx.fillStyle = c.accent;
  ctx.font = '700 38px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(c.unit, W / 2, H / 2 + 78);

  ctx.fillStyle = dark ? '#C8C3B8' : '#57534B';
  ctx.font = '500 26px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(c.sub, W / 2, H / 2 + 138);
  ctx.restore();
}

function drawClosing(scene, localT, globalT) {
  const hitTime = drops.length >= 4 ? drops[3] : scene.start + 3.4;
  const hitDelta = globalT - hitTime;
  const pulse = hitDelta >= 0 && hitDelta < 0.7 ? Math.exp(-hitDelta * 6) * 0.04 : 0;

  ctx.fillStyle = '#FAF9F6';
  ctx.fillRect(0, 0, W, H);
  drawGrid(false);

  ctx.fillStyle = '#C8231B';
  ctx.fillRect(0, 0, 26, H);
  ctx.fillStyle = '#1446A0';
  ctx.fillRect(W - 26, 0, 26, H);

  const enter = easeOutCubic(Math.min(1, localT / 0.65));
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(0.96 + 0.04 * enter + pulse, 0.96 + 0.04 * enter + pulse);

  drawCarbeneLogo(0, -182, 168, false, 1);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#181715';
  ctx.font = '800 92px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(CFG.brand.name, 0, -16);

  ctx.fillStyle = '#181715';
  ctx.fillRect(198, -82, 134, 46);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px "Sarasa UI SC", monospace';
  ctx.fillText(CFG.brand.version, 265, -49);

  ctx.fillStyle = '#57534B';
  ctx.font = '600 32px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.subtitleZh, 0, 48);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(-530, 92, 1060, 56);
  ctx.strokeStyle = '#181715';
  ctx.lineWidth = 2;
  ctx.strokeRect(-530, 92, 1060, 56);
  ctx.fillStyle = '#181715';
  ctx.font = '600 24px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(CFG.brand.platforms, 0, 129);

  ctx.fillStyle = '#1446A0';
  ctx.font = '700 32px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(CFG.brand.webUrl + '   ·   ' + CFG.brand.url, 0, 212);
  ctx.restore();
}

const boardImageCache = new Map();
async function loadBoardImage(file) {
  if (boardImageCache.has(file)) return boardImageCache.get(file);
  const im = new Image();
  im.src = './boards/' + file;
  try { await im.decode(); } catch { return null; }
  boardImageCache.set(file, im);
  return im;
}

async function drawBoardShowcase(scene, localT) {
  const dark = Boolean(scene.dark);
  ctx.fillStyle = dark ? '#0F1115' : '#FAF9F6';
  ctx.fillRect(0, 0, W, H);
  drawGrid(dark);
  ctx.fillStyle = scene.accentToken || '#C8231B';
  ctx.fillRect(0, 0, W, 6);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.globalAlpha = easeOutQuint(Math.min(1, localT / 0.35));
  ctx.fillStyle = dark ? '#FFFFFF' : '#181715';
  ctx.font = '800 36px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.titleZh || '', 80, 64);
  ctx.fillStyle = dark ? '#A6A29A' : '#5E5A52';
  ctx.font = '500 19px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.subtitleZh || '', 80, 96);
  const pillText = scene.actLabel || '';
  ctx.font = '700 17px "Sarasa UI SC", monospace';
  const pw = Math.ceil(ctx.measureText(pillText).width) + 34;
  const pillX = 80 + 1760 - pw;
  ctx.fillStyle = dark ? '#171B24' : '#FFFFFF';
  ctx.fillRect(pillX, 36, pw, 38);
  ctx.strokeStyle = scene.accentToken || '#181715';
  ctx.lineWidth = 2;
  ctx.strokeRect(pillX, 36, pw, 38);
  ctx.textAlign = 'center';
  ctx.fillStyle = dark ? '#FFFFFF' : '#181715';
  ctx.fillText(pillText, pillX + pw / 2, 61);
  if (scene.statBadge) {
    const statText = scene.statBadge;
    ctx.font = '700 16px "Sarasa UI SC", monospace';
    const sw = Math.ceil(ctx.measureText(statText).width) + 28;
    const sx = pillX - sw - 12;
    ctx.fillStyle = scene.accentToken || '#181715';
    ctx.fillRect(sx, 36, sw, 38);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(statText, sx + sw / 2, 61);
  }
  ctx.restore();
  const img = await loadBoardImage(scene.image || '');
  if (!img) return;
  const enter = easeOutQuint(Math.min(1, localT / 0.28));
  const availW = FR.w, availH = FR.h;
  // 严格 1:1 适配框内，零放大、零缩放动画、绝不溢出遮挡顶栏标题
  const scale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = FR.x + (availW - dw) / 2;
  const dy = FR.y + (availH - dh) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(FR.x, FR.y, FR.w, FR.h);
  ctx.clip();
  ctx.globalAlpha = enter;
  ctx.shadowColor = dark ? 'rgba(0,0,0,0.62)' : 'rgba(24,23,21,0.16)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(dx, dy, dw, dh);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.strokeStyle = dark ? '#2D3442' : '#CFCBC0';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(dx, dy, dw, dh);
  ctx.restore();
}

function drawChapterCard(scene, localT, globalT) {
  const dark = Boolean(scene.dark);
  const accent = scene.accentToken || '#C8231B';
  ctx.fillStyle = dark ? '#0F1115' : '#FAF9F6';
  ctx.fillRect(0, 0, W, H);
  drawGrid(dark);

  // Top progress bar
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W * Math.min(1, globalT / totalSec), 6);

  // Left vertical Swiss accent bar
  const barE = easeOutQuint(Math.min(1, localT / 0.38));
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 22 * barE, H);

  // Subtle exit fade on last 0.28s
  const exitAlpha = Math.min(1, Math.max(0, (scene.durationSec - localT) / 0.28));
  const e1 = easeOutQuint(Math.min(1, localT / 0.42));
  const e2 = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.18) / 0.42)));

  ctx.save();
  ctx.globalAlpha = e1 * exitAlpha;
  ctx.textAlign = 'left';

  // Big ghost chapter number on right
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(24,23,21,0.05)';
  ctx.font = '900 340px "Sarasa UI SC", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(scene.chapterNo || '01', W - 110, H / 2 + 125);

  ctx.textAlign = 'left';
  // Eyebrow pill
  const eyebrow = (scene.actLabel || 'CHAPTER') + '  ·  CARBENE ' + (CFG.brand.version || 'v1.0.1');
  ctx.fillStyle = accent;
  ctx.font = '700 22px "Sarasa UI SC", monospace';
  ctx.fillText(eyebrow, 160, H / 2 - 108 + (1 - e1) * 18);

  // Main chapter title
  ctx.fillStyle = dark ? '#FFFFFF' : '#181715';
  ctx.font = '800 68px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.titleZh || '', 160, H / 2 - 14 + (1 - e1) * 24);

  // Accent rule
  ctx.fillStyle = accent;
  ctx.fillRect(160, H / 2 + 24, 180 * e2, 5);

  // Subtitle
  ctx.globalAlpha = e2 * exitAlpha;
  ctx.fillStyle = dark ? '#C8C3B8' : '#57534B';
  ctx.font = '500 28px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.subtitleZh || '', 160, H / 2 + 86 + (1 - e2) * 14);

  // Optional tags row
  if (Array.isArray(scene.tags) && scene.tags.length > 0) {
    let tx = 160;
    const ty = H / 2 + 150;
    ctx.font = '600 18px "Sarasa UI SC", monospace';
    for (const tag of scene.tags) {
      const tw = Math.ceil(ctx.measureText(tag).width) + 32;
      ctx.fillStyle = dark ? '#171B24' : '#FFFFFF';
      ctx.fillRect(tx, ty - 28, tw, 40);
      ctx.strokeStyle = dark ? '#2E3545' : '#D4CFC4';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(tx, ty - 28, tw, 40);
      ctx.fillStyle = dark ? '#E2E8F0' : '#2A2823';
      ctx.fillText(tag, tx + 16, ty - 1);
      tx += tw + 14;
    }
  }
  ctx.restore();
}

async function renderAt(tSec) {
  const globalT = Math.max(0, Math.min(totalSec, tSec));
  let idx = timeline.findIndex((s) => globalT >= s.start && globalT < s.end);
  if (idx === -1) idx = timeline.length - 1;
  const scene = timeline[idx];
  const localT = globalT - scene.start;

  if (scene.kind === 'kinetic_intro') {
    drawPrologue(localT * (2.4 / Math.max(0.2, scene.durationSec)));
  } else if (scene.kind === 'chapter_card') {
    drawChapterCard(scene, localT, globalT);
  } else if (scene.kind === 'kinetic_metrics') {
    drawMetrics(scene, localT);
  } else if (scene.kind === 'board_showcase') {
    await drawBoardShowcase(scene, localT);
  } else if (scene.kind === 'closing_card') {
    drawClosing(scene, localT, globalT);
  } else {
    // Live action 1:1 studio presentation — ZERO crop-zoom, ZERO overlapping black bar!
    const isDark = typeof scene.darkAfterSec === 'number' && localT >= scene.darkAfterSec;
    ctx.fillStyle = isDark ? '#0D1016' : '#F3F1EC';
    ctx.fillRect(0, 0, W, H);
    drawGrid(isDark);

    // Top breathing header (y = 0..112) strictly ABOVE the live UI window
    ctx.fillStyle = scene.accentToken || '#C8231B';
    ctx.fillRect(0, 0, W * Math.min(1, globalT / totalSec), 5);

    const enter = easeOutQuint(Math.min(1, localT / 0.28));
    const headAlpha = enter;
    ctx.save();
    ctx.globalAlpha = headAlpha;
    ctx.fillStyle = scene.accentToken || '#C8231B';
    ctx.fillRect(FR.x, 30, 10, 58);

    ctx.textAlign = 'left';
    ctx.fillStyle = isDark ? '#FFFFFF' : '#181715';
    ctx.font = '700 34px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(scene.titleZh || '', FR.x + 26, 60);

    ctx.fillStyle = isDark ? '#A6A29A' : '#5E5A52';
    ctx.font = '500 19px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(scene.subtitleZh || '', FR.x + 26, 89);

    // Right outlined act pill + optional compact metric stat badge
    const pillText = scene.actLabel || '';
    ctx.font = '700 17px "Sarasa UI SC", monospace';
    const pw = Math.ceil(ctx.measureText(pillText).width) + 34;
    const pillX = FR.x + FR.w - pw;
    ctx.fillStyle = isDark ? '#171B24' : '#FFFFFF';
    ctx.fillRect(pillX, 40, pw, 38);
    ctx.strokeStyle = scene.accentToken || '#181715';
    ctx.lineWidth = 2;
    ctx.strokeRect(pillX, 40, pw, 38);
    ctx.textAlign = 'center';
    ctx.fillStyle = isDark ? '#FFFFFF' : '#181715';
    ctx.fillText(pillText, pillX + pw / 2, 65);

    if (scene.statBadge) {
      const statText = scene.statBadge;
      ctx.font = '700 16px "Sarasa UI SC", monospace';
      const sw = Math.ceil(ctx.measureText(statText).width) + 28;
      const sx = pillX - sw - 12;
      ctx.fillStyle = scene.accentToken || '#181715';
      ctx.fillRect(sx, 40, sw, 38);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(statText, sx + sw / 2, 65);
    }
    ctx.restore();

    // 1:1 pixel-sharp live app window
    const manifest = MANIFESTS[scene.id];
    const frameIdx = manifest
      ? Math.min(manifest.frameFiles.length - 1, Math.max(0, Math.floor(localT * (manifest.fps || 30))))
      : 0;
    const img = manifest ? await loadClipImage(scene.id, manifest.frameFiles[frameIdx]) : null;
    const slideX = (1 - enter) * 26;

    ctx.save();
    ctx.shadowColor = isDark ? 'rgba(0,0,0,0.62)' : 'rgba(24,23,21,0.16)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = isDark ? '#11151D' : '#FFFFFF';
    ctx.fillRect(FR.x + slideX, FR.y, FR.w, FR.h);
    ctx.restore();

    if (img) {
      ctx.drawImage(img, FR.x + slideX, FR.y, FR.w, FR.h);
    }
    ctx.strokeStyle = isDark ? '#2D3442' : '#CFCBC0';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(FR.x + slideX, FR.y, FR.w, FR.h);
  }

  // Subtle clean accent flash on major musical drops
  for (const dt of drops.slice(0, 3)) {
    const d = globalT - dt;
    if (d >= 0 && d < 0.22) {
      ctx.fillStyle = 'rgba(255,255,255,' + ((1 - d / 0.22) * 0.26).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  // Clean fade-out on final 1.2s
  if (totalSec - globalT < 1.2) {
    const a = 1 - Math.max(0, (totalSec - globalT) / 1.2);
    ctx.fillStyle = 'rgba(15,15,14,' + a.toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }

  scrub.value = String(Math.round((globalT / totalSec) * 1000));
  timeLabel.textContent = globalT.toFixed(1) + ' / ' + totalSec.toFixed(1) + ' s';
}

window.__promoRenderAt = renderAt;
window.__promoReady = false;
document.fonts.ready.then(async () => {
  await renderAt(0);
  window.__promoReady = true;
});

let playing = false;
let curTime = 0;
let lastTs = performance.now();
  const audioDelay = (CFG.audio && Number(CFG.audio.delaySec)) || 0;
  const audioLoops = Math.max(1, (CFG.audio && Number(CFG.audio.loops)) || 1);
  if (bgm && audioLoops > 1) bgm.loop = true;
  const syncBgm = (t, allowPlay) => {
    if (!bgm) return;
    if (t < audioDelay) {
      bgm.pause();
      if (bgm.currentTime > 0.05) bgm.currentTime = 0;
      return;
    }
    const rawTarget = Math.max(0, t - audioDelay);
    const dur = bgm.duration && isFinite(bgm.duration) && bgm.duration > 1 ? bgm.duration : 58.91;
    const target = audioLoops > 1 ? (rawTarget % dur) : rawTarget;
    if (allowPlay && bgm.paused) {
      bgm.currentTime = target;
      bgm.play().catch(() => {});
    } else if (!allowPlay && Math.abs(bgm.currentTime - target) > 0.25) {
      bgm.currentTime = target;
    }
  };
const loop = async (now) => {
  const dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;
  if (playing) {
    curTime += dt;
    syncBgm(curTime, true);
    if (curTime >= totalSec) {
      curTime = 0;
      syncBgm(0, false);
    }
    await renderAt(curTime);
  }
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

playBtn.onclick = () => {
  playing = !playing;
  playBtn.textContent = playing ? '暂停' : '播放';
  if (bgm) {
    if (playing) syncBgm(curTime, true);
    else bgm.pause();
  }
};
restartBtn.onclick = () => {
  curTime = 0; playing = true; playBtn.textContent = '暂停';
  syncBgm(0, false);
  void renderAt(0);
};
scrub.oninput = () => {
  curTime = (Number(scrub.value) / 1000) * totalSec;
  syncBgm(curTime, playing);
  void renderAt(curTime);
};
</script>
</body>
</html>
`;
}

async function encodeMp4FromCanvas(edgeBin, ffmpegBin) {
  const totalSec = config.scenes.reduce((acc, s) => acc + s.durationSec, 0);
  const totalFrames = Math.round(totalSec * FPS);
  const bgmFile = config.audio?.file ? path.join(outDir, config.audio.file) : null;
  const hasBgm = bgmFile && fs.existsSync(bgmFile);
  const mp4Path = path.join(outDir, 'carbene_promo_1080p.mp4');

  const { server, port } = await startStaticServer(outDir, { '/fonts/': fontsDir });
  const debugPort = 9900 + Math.floor(Math.random() * 400); // 与 captureAllClips 的 9280–9679 严格错开，避免残留 Edge 端口碰撞连到错误页面
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-v2-enc-'));

  console.log(`Encoding ${totalFrames} studio frames (${totalSec.toFixed(2)}s @ ${FPS}fps) via ${ffmpegBin}...`);

  const edgeProc = spawn(edgeBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    '--window-size=1920,1080',
    `http://127.0.0.1:${port}/promo_player.html`,
  ], { stdio: 'ignore' });

  const audioDelayMs = Math.round(((config.audio && Number(config.audio.delaySec)) || 0) * 1000);
  const audioLoops = Math.max(1, (config.audio && Number(config.audio.loops)) || 1);
  const ffArgs = ['-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(FPS), '-i', '-'];
  if (hasBgm) {
    if (audioLoops > 1) {
      ffArgs.push('-stream_loop', String(audioLoops - 1));
    }
    ffArgs.push('-i', bgmFile);
  }
  ffArgs.push(
    '-c:v', 'libx265', '-preset', 'medium', '-crf', '22',
    '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-x265-params', 'log-level=error',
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
    // 显式导航到本进程静态服务器上的播放器页面，避免 Edge 启动时 /json 首次返回 about:blank 或新标签页
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/promo_player.html` });
    for (let i = 0; i < 120; i++) {
      const st = await cdp.evalVal(`({ ready: Boolean(window.__promoReady), fn: typeof window.__promoRenderAt === 'function', href: location.href })`);
      if (st && st.ready && st.fn) break;
      await sleep(150);
    }
    const fnOk = await cdp.evalVal(`typeof window.__promoRenderAt === 'function'`);
    if (!fnOk) {
      const hrefNow = await cdp.evalVal(`location.href`);
      throw new Error(`promo player did not initialize at ${hrefNow}`);
    }
    const startTs = Date.now();
    for (let f = 0; f < totalFrames; f++) {
      const t = f / FPS;
      const dataUrl = await cdp.evalVal(
        `(async () => { await window.__promoRenderAt(${t.toFixed(4)}); return document.getElementById('stage').toDataURL('image/jpeg', 0.95); })()`
      );
      const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
      if (!ffProc.stdin.write(buf)) await once(ffProc.stdin, 'drain');
      if ((f + 1) % 300 === 0 || f + 1 === totalFrames) {
        console.log(`  [frame ${f + 1}/${totalFrames}] ${Math.round(((f + 1) / totalFrames) * 100)}% (${((Date.now() - startTs) / 1000).toFixed(1)}s)`);
      }
    }
    ffProc.stdin.end();
    const [code] = await once(ffProc, 'close');
    if (code !== 0) throw new Error(`ffmpeg exit ${code}: ${ffStderr}`);
  } finally {
    if (cdp) cdp.close();
    edgeProc.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  console.log(`Encoded MP4: ${path.relative(repoRoot, mp4Path)} (${(fs.statSync(mp4Path).size / (1024 * 1024)).toFixed(2)} MB)`);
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
  fs.writeFileSync(path.join(outDir, 'promo_player.html'), buildPromoPlayerHtml(config, manifests), 'utf8');
  console.log(`Generated v2 studio player: docs/promo/promo_player.html`);
  const ffmpegBin = findFfmpegBinary();
  if (ffmpegBin && !process.argv.includes('--skip-encode')) await encodeMp4FromCanvas(edgeBin, ffmpegBin);
  else console.log('INFO: ffmpeg not found.');
}

main().catch((err) => {
  console.error('PROMO V2 FAILED:', err);
  process.exit(1);
});
