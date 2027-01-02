#!/usr/bin/env node
/**
 * Reusable live-app CDP recorder for Carbene feature guide videos.
 *
 * - Serves dist/ + public/fonts on 127.0.0.1:0 (zero npm deps; Node 22 native fetch + WebSocket)
 * - Drives Headless Edge at 1920x1080 @ 1x
 * - Injects crisp vector cursor, Bezier glides, crimson click ripple, top-left frosted topic pill,
 *   and bottom-right keycap toast
 * - Encodes each shot directly to exact-frame-count 24 fps CFR H.264 BT.709 MP4 via FFmpeg
 *
 * Usage:
 *   node scripts/feature_video/capture_live.mjs [--config project.json] [--only c1s1,c2s1] [--skip-existing]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LIVE_RECIPES } from './live_recipes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

const args = process.argv.slice(2);
const cfgIdx = args.indexOf('--config');
const cfgPath = cfgIdx >= 0 ? path.resolve(args[cfgIdx + 1]) : path.join(HERE, 'project.json');
const proj = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const skipExisting = args.includes('--skip-existing');
const onlyIdx = args.indexOf('--only');
const onlySet = onlyIdx >= 0
  ? new Set(args[onlyIdx + 1].split(',').map((s) => s.trim()).filter(Boolean))
  : null;

const DIST_DIR = path.resolve(REPO, proj.paths.distDir);
const FONTS_DIR = path.resolve(REPO, proj.paths.fontsDir);
const BUILD_DIR = path.resolve(proj.paths.buildDir);
const CLIPS_DIR = path.join(BUILD_DIR, 'live_clips');
const FRAMES_ROOT = path.join(BUILD_DIR, 'live_frames');
const TL_PATH = path.join(BUILD_DIR, 'timeline.json');
const W = proj.width || 1920;
const H = proj.height || 1080;
const FPS = proj.fps || 24;

const FFMPEG = [
  process.env.FFMPEG_PATH,
  'C:\\Program Files (x86)\\FormatFactory\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffmpeg.exe',
].find((p) => p && fs.existsSync(p));

const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((p) => p && fs.existsSync(p));

if (!FFMPEG) { console.error('ERROR: ffmpeg not found'); process.exit(1); }
if (!EDGE) { console.error('ERROR: Edge/Chrome not found'); process.exit(1); }
if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  console.error('ERROR: dist/index.html missing. Build the app first.');
  process.exit(1);
}
if (!fs.existsSync(TL_PATH)) {
  console.error('ERROR: timeline.json missing. Run build_timeline.py first.');
  process.exit(1);
}

const timeline = JSON.parse(fs.readFileSync(TL_PATH, 'utf8'));
fs.mkdirSync(CLIPS_DIR, { recursive: true });
fs.mkdirSync(FRAMES_ROOT, { recursive: true });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  '.onnx': 'application/octet-stream',
  '.sqlite': 'application/octet-stream',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        if (urlPath.startsWith('/fonts/')) {
          const fp = path.join(FONTS_DIR, urlPath.slice('/fonts/'.length));
          if (fp.startsWith(FONTS_DIR) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
            res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
            fs.createReadStream(fp).pipe(res);
            return;
          }
        }
        let fp = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
        if (!fp.startsWith(DIST_DIR) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
          fp = path.join(DIST_DIR, 'index.html');
        }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        fs.createReadStream(fp).pipe(res);
      } catch (e) {
        res.writeHead(500);
        res.end(String(e));
      }
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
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
        if (m.error) rej(new Error(m.error.message || JSON.stringify(m.error)));
        else res(m.result);
      }
    });
  }
  send(method, params = {}, timeoutMs = 12000) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          rej(new Error(`CDP timeout (${timeoutMs}ms): ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        res: (v) => { clearTimeout(timer); res(v); },
        rej: (e) => { clearTimeout(timer); rej(e); },
      });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        rej(e);
      }
    });
  }
  async evalVal(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r?.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'JS eval error');
    }
    return r?.result?.value;
  }
  async screenshotJpg(quality = 90) {
    const r = await this.send('Page.captureScreenshot', { format: 'jpeg', quality, fromSurface: true });
    return Buffer.from(r.data, 'base64');
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function waitForDebug(port, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const j = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = j.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('Headless Edge CDP did not become ready');
}

async function injectOverlay(cdp) {
  await cdp.evalVal(`(() => {
    if (document.getElementById('__cb_fv_cursor')) return;
    const style = document.createElement('style');
    style.id = '__cb_fv_style';
    style.textContent = \`
      @keyframes cbFvRipple {
        0% { transform: translate(-50%, -50%) scale(0.42); opacity: 0.95; }
        100% { transform: translate(-50%, -50%) scale(2.25); opacity: 0; }
      }
      .__cb_fv_ripple {
        position: fixed; width: 34px; height: 34px; border-radius: 999px;
        border: 3px solid #C8231B; background: rgba(200,35,27,0.16);
        pointer-events: none; z-index: 999998;
        animation: cbFvRipple 0.52s cubic-bezier(.16,1,.3,1) forwards;
      }
      #__cb_fv_cursor {
        position: fixed; left: 960px; top: 540px; width: 26px; height: 26px;
        pointer-events: none; z-index: 999999;
        filter: drop-shadow(0 2px 5px rgba(0,0,0,0.45));
        transition: transform 0.08s ease-out;
      }
      #__cb_fv_cursor.pressing { transform: scale(0.82); }
      #__cb_fv_pill {
        position: fixed; left: 24px; top: 58px; z-index: 999990;
        display: inline-flex; align-items: center; gap: 10px;
        padding: 7px 14px; border-radius: 6px;
        background: rgba(244, 241, 234, 0.90);
        border: 1px solid rgba(24, 25, 28, 0.18);
        box-shadow: 0 6px 22px rgba(24, 25, 28, 0.12);
        backdrop-filter: blur(8px);
        color: #18191C; font-family: "Sarasa UI SC SemiBold", "Sarasa UI SC", "Microsoft YaHei", sans-serif;
        font-size: 16px; letter-spacing: 0.2px; pointer-events: none;
        opacity: 0; transition: opacity 0.25s ease;
      }
      #__cb_fv_pill.show { opacity: 1; }
      #__cb_fv_pill .dot {
        width: 8px; height: 8px; border-radius: 999px; background: #C8231B; flex-shrink: 0;
      }
      #__cb_fv_key {
        position: fixed; right: 28px; bottom: 112px; z-index: 999990;
        padding: 6px 13px; border-radius: 6px;
        background: rgba(24, 25, 28, 0.88);
        border: 1px solid rgba(255,255,255,0.22);
        color: #FFFFFF; font-family: "Sarasa Mono SC", Consolas, monospace;
        font-size: 15px; letter-spacing: 0.4px; pointer-events: none;
        box-shadow: 0 8px 20px rgba(0,0,0,0.28);
        opacity: 0; transition: opacity 0.2s ease;
      }
      #__cb_fv_key.show { opacity: 1; }
    \`;
    document.head.appendChild(style);

    const cur = document.createElement('div');
    cur.id = '__cb_fv_cursor';
    cur.innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><path d="M2 1.5L2 21.5L7.6 16.3L11.4 23.6L14.8 21.9L11.1 14.8L18.4 14.4L2 1.5Z" fill="#111111" stroke="#FFFFFF" stroke-width="1.8" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cur);

    const pill = document.createElement('div');
    pill.id = '__cb_fv_pill';
    pill.innerHTML = '<span class="dot"></span><span class="txt"></span>';
    document.body.appendChild(pill);

    const key = document.createElement('div');
    key.id = '__cb_fv_key';
    document.body.appendChild(key);

    window.__cbCursorPos = { x: 960, y: 540 };
    window.__cbMoveCursor = (x, y) => {
      const cx = Math.max(4, Math.min(window.innerWidth - 4, Number(x) || 0));
      const cy = Math.max(4, Math.min(window.innerHeight - 4, Number(y) || 0));
      window.__cbCursorPos = { x: cx, y: cy };
      cur.style.left = cx + 'px';
      cur.style.top = cy + 'px';
    };
    window.__cbPulseAt = (x, y) => {
      window.__cbMoveCursor(x, y);
      cur.classList.add('pressing');
      setTimeout(() => cur.classList.remove('pressing'), 120);
      const el = document.createElement('div');
      el.className = '__cb_fv_ripple';
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 550);
    };
    window.__cbSetPill = (txt) => {
      const el = document.getElementById('__cb_fv_pill');
      if (!el) return;
      if (!txt) { el.classList.remove('show'); return; }
      el.querySelector('.txt').textContent = txt;
      el.classList.add('show');
    };
    window.__cbShowKey = (txt) => {
      const el = document.getElementById('__cb_fv_key');
      if (!el) return;
      if (!txt) { el.classList.remove('show'); return; }
      el.textContent = txt;
      el.classList.add('show');
    };
  })()`);
}

export class RecSession {
  constructor(cdp, shot, frameDir) {
    this.cdp = cdp;
    this.shot = shot;
    this.frameDir = frameDir;
    this.targetFrames = shot.frames;
    this.written = 0;
    this.keyIdx = 0;
    this.runs = [];
    this.lastFile = null;
  }

  async snap() {
    if (this.written >= this.targetFrames) return;
    const buf = await this.cdp.screenshotJpg(90);
    const name = `k_${String(this.keyIdx++).padStart(4, '0')}.jpg`;
    fs.writeFileSync(path.join(this.frameDir, name), buf);
    this.lastFile = name;
    this.runs.push({ file: name, frames: 1 });
    this.written += 1;
  }

  dup(count) {
    if (!this.lastFile || this.runs.length === 0) return;
    const take = Math.min(Math.max(0, count), this.targetFrames - this.written);
    if (take <= 0) return;
    this.runs[this.runs.length - 1].frames += take;
    this.written += take;
  }

  get remainingFrames() {
    return Math.max(0, this.targetFrames - this.written);
  }

  async clickDockTab(slot, tab, fallbackText = null, { glideSec = 0.45, waitAfterSec = 0.8 } = {}) {
    const sel = `return document.querySelector('[data-dock-slot="${slot}"] [data-slot-tab="${tab}"]')`;
    const ok = await this.clickFn(sel, { glideSec, waitAfterSec });
    if (ok) return true;
    if (fallbackText) return this.clickText(fallbackText, { scope: 'aside', glideSec, waitAfterSec });
    return false;
  }

  copyPoster(outFile, ratio = 0.48) {
    if (this.runs.length === 0) return false;
    const target = Math.floor(this.targetFrames * ratio);
    let acc = 0;
    let chosen = this.runs[this.runs.length - 1].file;
    for (const r of this.runs) {
      if (acc + r.frames > target) { chosen = r.file; break; }
      acc += r.frames;
    }
    const src = path.join(this.frameDir, chosen);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, outFile);
      return true;
    }
    return false;
  }

  async setPill(text) {
    await this.cdp.evalVal(`window.__cbSetPill?.(${JSON.stringify(text || '')})`);
  }

  async showKey(text, holdSec = 1.4) {
    await this.cdp.evalVal(`window.__cbShowKey?.(${JSON.stringify(text || '')})`);
    if (text && holdSec > 0) {
      await this.hold(holdSec, 4);
      await this.cdp.evalVal(`window.__cbShowKey?.('')`);
    }
  }

  /** Capture a static or slowly-updating hold for `sec` seconds using `samples` live screenshots spread across the hold. */
  async hold(sec, samples = 3) {
    const frames = Math.max(1, Math.min(this.remainingFrames, Math.round(sec * FPS)));
    if (frames <= 0) return;
    const n = Math.max(1, Math.min(samples, frames));
    const per = Math.floor(frames / n);
    let left = frames;
    for (let i = 0; i < n; i++) {
      await this.snap();
      const rep = (i === n - 1 ? left : per) - 1;
      if (rep > 0) this.dup(rep);
      left -= (rep + 1);
      if (i < n - 1) await sleep(Math.min(350, (sec * 1000) / n));
    }
  }

  /** Capture real UI animation for `sec` seconds (snapping at ~6-8 fps and duplicating to 24 fps smoothly). */
  async captureAnimation(sec, sampleFps = 6) {
    const total = Math.max(1, Math.min(this.remainingFrames, Math.round(sec * FPS)));
    const step = Math.max(1, Math.round(FPS / sampleFps));
    let done = 0;
    while (done < total && this.remainingFrames > 0) {
      const t0 = Date.now();
      await this.snap();
      const take = Math.min(step, total - done);
      if (take > 1) this.dup(take - 1);
      done += take;
      const wait = Math.max(0, (take / FPS) * 1000 - (Date.now() - t0));
      if (wait > 10 && done < total) await sleep(wait);
    }
  }

  async glideTo(tx, ty, durationSec = 0.55) {
    const start = await this.cdp.evalVal(`window.__cbCursorPos || { x: 960, y: 540 }`);
    const sx = start?.x ?? 960;
    const sy = start?.y ?? 540;
    const dist = Math.hypot(tx - sx, ty - sy);
    const totalFrames = Math.max(4, Math.min(this.remainingFrames, Math.round(durationSec * FPS)));
    if (dist < 4) {
      await this.cdp.evalVal(`window.__cbMoveCursor?.(${tx.toFixed(1)}, ${ty.toFixed(1)})`);
      await this.snap();
      if (totalFrames > 1) this.dup(totalFrames - 1);
      return;
    }
    const nx = -(ty - sy) / dist;
    const ny = (tx - sx) / dist;
    const arc = Math.min(40, dist * 0.08) * (tx >= sx ? 1 : -1);
    const mx = (sx + tx) / 2 + nx * arc;
    const my = (sy + ty) / 2 + ny * arc;
    // Sample every 4th frame for smooth glide encoded cleanly at 24fps
    const stride = 4;
    for (let f = 0; f < totalFrames && this.remainingFrames > 0; f += stride) {
      const raw = Math.min(1, (f + stride) / totalFrames);
      const t = 1 - Math.pow(1 - raw, 3);
      const inv = 1 - t;
      const x = inv * inv * sx + 2 * inv * t * mx + t * t * tx;
      const y = inv * inv * sy + 2 * inv * t * my + t * t * ty;
      await this.cdp.evalVal(`window.__cbMoveCursor?.(${x.toFixed(1)}, ${y.toFixed(1)})`);
      await this.snap();
      const dupN = Math.min(stride - 1, totalFrames - f - 1);
      if (dupN > 0) this.dup(dupN);
    }
  }

  async _findCenter(finderBody) {
    return this.cdp.evalVal(`(() => {
      const el = (() => { ${finderBody} })();
      if (!el) return null;
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
  }

  async clickFn(finderBody, { glideSec = 0.5, waitAfterSec = 0.45, dblclick = false, ripple = true } = {}) {
    const pos = await this._findCenter(finderBody);
    if (!pos) return false;
    await this.glideTo(pos.x, pos.y, glideSec);
    if (ripple) await this.cdp.evalVal(`window.__cbPulseAt?.(${pos.x}, ${pos.y})`);
    await this.snap();
    this.dup(2);
    await this.cdp.evalVal(`(() => {
      const el = (() => { ${finderBody} })();
      if (!el) return;
      el.focus?.();
      el.click?.();
      if (${dblclick ? 'true' : 'false'}) {
        el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: ${pos.x}, clientY: ${pos.y} }));
      }
    })()`);
    await sleep(Math.round(waitAfterSec * 1000));
    await this.hold(Math.min(0.6, waitAfterSec), 2);
    return true;
  }

  async clickText(text, { scope = 'document', exact = false, tag = 'button', glideSec = 0.5, waitAfterSec = 0.45 } = {}) {
    const rootsExpr = scope === 'aside'
      ? `Array.from(document.querySelectorAll('aside'))`
      : `[(${scope}) || document]`;
    const body = `
      const roots = ${rootsExpr}.filter(Boolean);
      const target = ${JSON.stringify(text)};
      const exact = ${exact ? 'true' : 'false'};
      const els = roots.flatMap(root => Array.from(root.querySelectorAll(${JSON.stringify(tag)})));
      const vis = els.filter(e => {
        const r = e.getBoundingClientRect();
        return r.width > 4 && r.height > 4 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
      });
      return vis.find(e => {
        const t = (e.textContent || '').replace(/\\s+/g, ' ').trim();
        return exact ? t === target : t.includes(target);
      }) || vis.find(e => ((e.title || '') + ' ' + (e.getAttribute('aria-label') || '')).includes(target)) || null;
    `;
    return this.clickFn(body, { glideSec, waitAfterSec });
  }

  async clickTitle(text, { scope = 'document', glideSec = 0.48, waitAfterSec = 0.45 } = {}) {
    const rootsExpr = scope === 'aside'
      ? `Array.from(document.querySelectorAll('aside'))`
      : `[(${scope}) || document]`;
    const body = `
      const roots = ${rootsExpr}.filter(Boolean);
      const target = ${JSON.stringify(text)};
      const els = roots.flatMap(root => Array.from(root.querySelectorAll('button, [role="button"], a')));
      return els.find(e => {
        const r = e.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return false;
        const ti = (e.title || '') + ' ' + (e.getAttribute('aria-label') || '');
        return ti.includes(target);
      }) || null;
    `;
    return this.clickFn(body, { glideSec, waitAfterSec });
  }

  async pressEscape(waitSec = 0.35) {
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(Math.round(waitSec * 1000));
  }

  async pressKey(key, code, vk, modifiers = 0) {
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, modifiers });
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers });
    await sleep(320);
  }

  async typeInto(finderBody, text, { glideSec = 0.45, clear = true, pressEnter = false } = {}) {
    const ok = await this.clickFn(finderBody, { glideSec, waitAfterSec: 0.25 });
    if (!ok) return false;
    if (clear) {
      await this.cdp.evalVal(`(() => {
        const el = (() => { ${finderBody} })();
        if (!el) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
          || Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(el, '');
        else el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
    }
    const chars = Array.from(text);
    const chunk = Math.max(1, Math.ceil(chars.length / 6));
    let cur = '';
    for (let i = 0; i < chars.length; i += chunk) {
      cur += chars.slice(i, i + chunk).join('');
      await this.cdp.evalVal(`(() => {
        const el = (() => { ${finderBody} })();
        if (!el) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
          || Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(el, ${JSON.stringify(cur)});
        else el.value = ${JSON.stringify(cur)};
        el.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await sleep(80);
      await this.snap();
      this.dup(1);
    }
    if (pressEnter) {
      await this.pressKey('Enter', 'Enter', 13);
      await this.snap();
      this.dup(2);
    }
    return true;
  }

  async openToolbox(itemText) {
    // Ensure no modal blocking header
    const opened = await this.clickText('工具箱', { scope: `document.querySelector('header')`, glideSec: 0.45, waitAfterSec: 0.35 });
    if (!opened) return false;
    await this.hold(0.4, 2);
    const clicked = await this.clickText(itemText, { scope: 'document', tag: 'button', glideSec: 0.45, waitAfterSec: 0.85 });
    return clicked;
  }

  async closeModals() {
    for (let i = 0; i < 3; i++) {
      const hasDialog = await this.cdp.evalVal(`Boolean(document.querySelector('[role="dialog"]'))`);
      if (!hasDialog) break;
      const closed = await this.cdp.evalVal(`(() => {
        const d = document.querySelector('[role="dialog"]');
        if (!d) return false;
        const btn = Array.from(d.querySelectorAll('button')).find(b => {
          const t = (b.title || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '');
          return /关闭|Close|×/.test(t) && b.getBoundingClientRect().left > window.innerWidth * 0.45;
        });
        if (btn) { btn.click(); return true; }
        return false;
      })()`);
      if (!closed) await this.pressEscape(0.25);
      else await sleep(260);
    }
    await this.cdp.evalVal(`document.body.click?.()`);
  }

  async resetCleanState(url) {
    await this.cdp.send('Page.navigate', { url });
    await sleep(1600);
    await this.cdp.evalVal(`try { localStorage.setItem('carbene_name_display_locale', 'zh'); } catch {}`);
    await this.cdp.evalVal(`document.fonts?.ready`);
    await sleep(400);
    await injectOverlay(this.cdp);
    await this.setPill(this.shot.pill || this.shot.title);
  }

  async padToEnd() {
    if (this.runs.length === 0) {
      try { await this.snap(); } catch {}
    }
    if (this.remainingFrames > 0) {
      this.dup(this.remainingFrames);
    }
  }

  encodeToMp4(outPath) {
    if (this.runs.length === 0) {
      throw new Error(`No keyframes captured for ${this.shot.id}`);
    }
    const listLines = [];
    for (const r of this.runs) {
      const fp = path.join(this.frameDir, r.file).replace(/\\/g, '/').replace(/'/g, "'\\''");
      listLines.push(`file '${fp}'`);
      listLines.push(`duration ${(r.frames / FPS).toFixed(6)}`);
    }
    // FFmpeg concat demuxer requires repeating the final file line
    const lastFp = path.join(this.frameDir, this.runs[this.runs.length - 1].file).replace(/\\/g, '/').replace(/'/g, "'\\''");
    listLines.push(`file '${lastFp}'`);
    const listPath = path.join(this.frameDir, 'frames.txt');
    fs.writeFileSync(listPath, listLines.join('\n') + '\n', 'utf8');

    const ffArgs = [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'concat', '-safe', '0',
      '-i', listPath,
      '-vsync', 'cfr', '-r', String(FPS),
      '-frames:v', String(this.targetFrames),
      '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-movflags', '+faststart',
      outPath,
    ];
    const r = spawnSync(FFMPEG, ffArgs, { stdio: 'pipe' });
    if (r.status !== 0) {
      throw new Error(`FFmpeg encode failed for ${this.shot.id}: ${r.stderr.toString('utf8').slice(-800)}`);
    }
    const mb = (fs.statSync(outPath).size / 1048576).toFixed(2);
    console.log(`  [live] ${this.shot.id.padEnd(8)} ${this.runs.length}k / ${this.written}/${this.targetFrames}f (${(this.targetFrames / FPS).toFixed(1)}s) -> ${mb} MB`);
  }

  cleanupFrames() {
    try { fs.rmSync(this.frameDir, { recursive: true, force: true }); } catch {}
  }
}

async function launchEdgeSession(baseUrl) {
  const debugPort = 9550 + Math.floor(Math.random() * 250);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-fv-live-'));
  const edgeProc = spawn(EDGE, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${debugPort}`,
    `--window-size=${W},${H}`,
    'about:blank',
  ], { stdio: 'ignore' });

  const page = await waitForDebug(debugPort);
  const cdp = new CdpClient(page.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: baseUrl });
  await sleep(3200);
  await cdp.evalVal(`document.fonts?.ready`).catch(() => {});
  return {
    cdp,
    close: () => {
      try { cdp?.close(); } catch {}
      try { edgeProc.kill('SIGKILL'); } catch {}
      try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
    },
  };
}

async function main() {
  const liveShots = timeline.shots.filter((s) => s.mode === 'live' && (!onlySet || onlySet.has(s.id)));
  console.log(`Recording ${liveShots.length} live shots (${W}x${H} @ ${FPS} fps)...`);
  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}/`;
  const posterDir = path.join(BUILD_DIR, 'montage_posters');
  fs.mkdirSync(posterDir, { recursive: true });

  let session = null;
  let shotsOnCurrentEdge = 0;

  try {
    session = await launchEdgeSession(baseUrl);

    for (let i = 0; i < liveShots.length; i++) {
      const shot = liveShots[i];
      const outPath = path.join(CLIPS_DIR, `${shot.id}.mp4`);
      if (skipExisting && fs.existsSync(outPath) && fs.statSync(outPath).size > 20000) {
        console.log(`  [skip] ${shot.id} (exists)`);
        continue;
      }
      const recipe = LIVE_RECIPES[shot.recipe];
      if (!recipe) {
        throw new Error(`Missing live recipe '${shot.recipe}' for shot '${shot.id}'`);
      }
      if (shotsOnCurrentEdge >= 10) {
        console.log('  [recycle] restarting Headless Edge to keep memory flat...');
        session?.close();
        session = await launchEdgeSession(baseUrl);
        shotsOnCurrentEdge = 0;
      }

      const frameDir = path.join(FRAMES_ROOT, shot.id);
      fs.rmSync(frameDir, { recursive: true, force: true });
      fs.mkdirSync(frameDir, { recursive: true });

      const t0 = Date.now();
      console.log(`  [rec] ${shot.id.padEnd(8)} ${shot.recipe} (${(shot.frames / FPS).toFixed(1)}s)...`);
      const rec = new RecSession(session.cdp, shot, frameDir);
      let needsRestart = false;
      try {
        await injectOverlay(session.cdp);
        await rec.closeModals();
        await rec.setPill(shot.pill || shot.title);
        await Promise.race([
          recipe(rec, { baseUrl, cdp: session.cdp, shot, proj, sleep }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('shot wall-clock timeout (75s)')), 75000)),
        ]);
      } catch (err) {
        const msg = err?.message || String(err);
        console.warn(`  [warn] recipe ${shot.recipe} (${shot.id}) error: ${msg} — padding current frame`);
        if (/CDP timeout|WebSocket|timeout|closed/i.test(msg)) needsRestart = true;
      }
      await rec.padToEnd();
      rec.copyPoster(path.join(posterDir, `${shot.id}.jpg`), 0.48);
      rec.encodeToMp4(outPath);
      rec.cleanupFrames();
      shotsOnCurrentEdge += 1;

      if (needsRestart && i < liveShots.length - 1) {
        console.log('  [recover] relaunching Headless Edge after timeout...');
        session?.close();
        session = await launchEdgeSession(baseUrl);
        shotsOnCurrentEdge = 0;
      }

      const dt = ((Date.now() - t0) / 1000).toFixed(1);
      if ((i + 1) % 5 === 0 || i === liveShots.length - 1) {
        console.log(`  progress: ${i + 1}/${liveShots.length} live shots (last ${dt}s)`);
      }
    }
  } finally {
    session?.close();
    try { server.close(); } catch {}
  }
}

main().catch((e) => {
  console.error('CAPTURE FAILED:', e);
  process.exit(1);
});
