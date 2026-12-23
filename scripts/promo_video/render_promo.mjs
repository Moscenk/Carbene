/**
 * Carbene v2 可复用声明式「真交互录屏 + 现代演播室合成」1080p 宣传片引擎
 *
 * 特点：
 *  - 零 npm 第三方依赖（Node 22 原生 fetch + WebSocket 驱动 Headless Edge CDP）
 *  - Phase 1: 在 1760×920 视口下真交互操作 dist/ 并实时抓取 JPEG 序列（含轻量点击波纹提示）
 *  - Phase 2: 在 1920×1080 简洁留白画框中以 1:1 像素锐利呈现（无莫名放大、无遮挡黑条），
 *             叠加动态矢量序幕、4 拍硬核数据卡、:CH2 收尾卡与 Glass_Corridor.mp3 精确卡点混流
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

async function injectClickRippleHelper(cdp) {
  await cdp.evalVal(`(() => {
    if (window.__cbRippleReady) return;
    window.__cbRippleReady = true;
    const style = document.createElement('style');
    style.textContent = \`
      @keyframes cbPromoRipple {
        0% { transform: translate(-50%, -50%) scale(0.45); opacity: 0.95; }
        100% { transform: translate(-50%, -50%) scale(2.1); opacity: 0; }
      }
      .__cb_promo_ripple {
        position: fixed; width: 34px; height: 34px; border-radius: 999px;
        border: 3px solid #C8231B; background: rgba(200,35,27,0.16);
        pointer-events: none; z-index: 99999;
        animation: cbPromoRipple 0.48s cubic-bezier(.16,1,.3,1) forwards;
      }
    \`;
    document.head.appendChild(style);
    window.__cbPulseAt = (x, y) => {
      const el = document.createElement('div');
      el.className = '__cb_promo_ripple';
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 520);
    };
  })()`);
}

async function pulseAndClickText(cdp, needle, { exact = false, scope = 'document' } = {}) {
  return cdp.evalVal(`(() => {
    const root = ${scope};
    if (!root) return false;
    const hit = Array.from(root.querySelectorAll('button, [role="button"]')).find(b => {
      if (b.offsetParent === null) return false;
      const t = (b.textContent || '').trim();
      return ${exact ? `t === ${JSON.stringify(needle)}` : `t.includes(${JSON.stringify(needle)})`};
    });
    if (!hit) return false;
    const r = hit.getBoundingClientRect();
    window.__cbPulseAt?.(r.left + r.width / 2, r.top + r.height / 2);
    hit.click();
    return true;
  })()`);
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
  const ok = await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length >= 5`);
  if (!ok) {
    await clickText(cdp, '旗舰教学关');
    await sleep(1600);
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

async function captureAllClips(edgeBin) {
  const { server, port } = await startStaticServer(distDir);
  const debugPort = 9280 + Math.floor(Math.random() * 400);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-v2-cap-'));
  console.log(`Launching Edge CDP (${VW}×${VH}) for live action capture...`);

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
    await injectClickRippleHelper(cdp);

    // Prepare clean flagship workspace in multi-col warm-white mode
    await ensureFlagship(cdp);
    await setThemeQuick(cdp, '暖白');
    await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('多栏'))?.click()`);
    await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="health_check"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="geom_data"]')?.click()`);
    await sleep(600);

    // --- 01: Infinite Canvas + 567k Instant Search (阿司匹林 -> 溴苯) ---
    await closeAllOverlays(cdp);
    await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('适应画布'))?.click()`);
    await sleep(450);
    await recordClip(cdp, '01_canvas_kb', 6.59, async (ctx) => {
      await ctx.waitUntilVirtual(1800);
      await cdp.evalVal(`(() => {
        const inp = document.querySelector('header input[type="text"], header input:not([type])');
        if (!inp) return;
        inp.focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(inp, '阿司匹林');
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await ctx.waitUntilVirtual(4000);
      await cdp.evalVal(`(() => {
        const inp = document.querySelector('header input[type="text"], header input:not([type])');
        if (!inp) return;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(inp, '溴苯');
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await ctx.waitUntilVirtual(5800);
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
    });

    // --- 02: 2D Node Editor (全部补齐氢 -> 规范化) -> 3D 立体 seamless switch ---
    await cdp.evalVal(`(() => {
      const nodes = Array.from(document.querySelectorAll('main div.cursor-grab'));
      const pick = nodes.find(n => (n.textContent || '').includes('丁烯')) || nodes[0];
      pick?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    })()`);
    await sleep(900);
    await recordClip(cdp, '02_editor_2d_3d', 5.2, async (ctx) => {
      await ctx.waitUntilVirtual(650);
      await pulseAndClickText(cdp, '全部补齐氢');
      await ctx.waitUntilVirtual(1750);
      await pulseAndClickText(cdp, '规范化');
      await ctx.waitUntilVirtual(2750);
      const sw3d = await pulseAndClickText(cdp, '3D 立体');
      console.log('  [editor 3d switch]', sw3d);
      await ctx.waitUntilVirtual(4450);
      await pulseAndClickText(cdp, '完成并返回画布');
    });

    // --- 03: Real-Substrate Mechanism Steps + Unified Encyclopedia Atlas ---
    await exitEditorIfNeeded(cdp);
    await closeAllOverlays(cdp);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="reaction"]')?.click()`);
    await sleep(400);
    await clickText(cdp, '详情', { exact: true, scope: `document.querySelector('main')` });
    await sleep(550);
    await cdp.evalVal(`(() => {
      const pane = document.querySelector('[data-dock-slot="right1"]');
      const mech = Array.from(pane?.querySelectorAll('*') || []).find(el => (el.textContent || '').trim().startsWith('实时机理'));
      mech?.scrollIntoView({ block: 'start' });
    })()`);
    await sleep(300);
    await recordClip(cdp, '03_mechanism_atlas', 5.54, async (ctx) => {
      await pulseAndClickText(cdp, '第1步', { scope: `document.querySelector('[data-dock-slot="right1"]')` });
      await ctx.waitUntilVirtual(1300);
      await pulseAndClickText(cdp, '第 2 步', { scope: `document.querySelector('[data-dock-slot="right1"]')` });
      await ctx.waitUntilVirtual(2500);
      await pulseAndClickText(cdp, '百科图谱', { scope: 'document' });
      await ctx.waitUntilVirtual(3400);
      const atlasOk = await pulseAndClickText(cdp, '机理图谱', { scope: `document.querySelector('[role="dialog"]')` });
      console.log('  [atlas switch]', atlasOk);
    });

    // --- 04: 3D Reaction Trajectory Playing + ESP Polarity Surface ---
    await closeAllOverlays(cdp);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
    await sleep(350);
    await clickText(cdp, '反应动画', { scope: `document.querySelector('[aria-label="3D 视图模式"]')` });
    await sleep(1400);
    const box3d = await cdp.evalVal(`(() => {
      const cv = document.querySelector('[data-dock-slot="right1"] canvas');
      if (!cv) return null;
      const r = cv.getBoundingClientRect();
      return { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) };
    })()`);
    await recordClip(cdp, '04_3d_traj_surface', 5.0, async (ctx) => {
      if (box3d) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box3d.cx, y: box3d.cy, button: 'left', clickCount: 1 });
        for (let i = 1; i <= 10; i++) {
          await ctx.waitUntilVirtual(i * 250);
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box3d.cx + i * 8, y: box3d.cy + Math.round(Math.sin(i / 3) * 8), button: 'left', buttons: 1 });
        }
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box3d.cx + 80, y: box3d.cy, button: 'left', clickCount: 1 });
      }
      await ctx.waitUntilVirtual(2950);
      await pulseAndClickText(cdp, '单分子', { exact: true, scope: `document.querySelector('[aria-label="3D 视图模式"]')` });
      await ctx.waitUntilVirtual(3550);
      const espOk = await pulseAndClickText(cdp, '极性', { exact: true, scope: `document.querySelector('[data-dock-slot="right1"]')` });
      console.log('  [esp surface]', espOk);
    });
    // Reset 3D surface to '无面' after clip 04 so later scenes stay buttery fast in headless software WebGL
    await clickText(cdp, '无面', { exact: true, scope: `document.querySelector('[data-dock-slot="right1"]')` });

    // --- 05: Macro Lab Live Play (t=0 -> 4.5s + thermo tab) ---
    await closeAllOverlays(cdp);
    await clickText(cdp, '工具箱', { exact: true, scope: `document.querySelector('header')` });
    await sleep(250);
    await clickText(cdp, '宏观实验');
    await sleep(200);
    await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
    await sleep(950);
    await recordClip(cdp, '05_macro_lab', 7.4, async (ctx) => {
      await ctx.waitUntilVirtual(350);
      const played = await pulseAndClickText(cdp, '播放', { exact: true, scope: 'document' });
      await ctx.waitUntilVirtual(3600);
      const macroState = await cdp.evalVal(`(() => {
        const txt = (document.body.innerText || '').replace(/\\s+/g, ' ');
        const mConv = txt.match(/转化率\\s*\\/\\s*理论收率[^%]{0,20}%/);
        const mTime = txt.match(/t\\s*=\\s*[0-9.]+\\s*(?:ms|s|min|h)/i);
        const pauseBtn = Array.from(document.querySelectorAll('button')).some(b => b.offsetParent !== null && (b.textContent || '').trim() === '暂停');
        return { pauseBtn, time: mTime?.[0] || null, conv: mConv?.[0] || null };
      })()`);
      console.log('  [macro check]', JSON.stringify({ played, ...macroState }));
      await ctx.waitUntilVirtual(4650);
      const switched = await pulseAndClickText(cdp, '温度 T(t)', { exact: false, scope: 'document' });
      console.log('  [macro thermo tab]', switched);
    });

    // --- 06: Bromobenzene (C6H5Br) 50-Isomer Enumerator + Smooth Scroll ---
    await closeAllOverlays(cdp);
    await cdp.evalVal(`(() => {
      const inp = document.querySelector('header input[type="text"], header input:not([type])');
      if (!inp) return;
      inp.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inp, '溴苯');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(750);
    const picked = await cdp.evalVal(`(() => {
      const rows = Array.from(document.querySelectorAll('.cb-bauhaus-card div.cursor-pointer, [role="listbox"] [role="option"], body div.cursor-pointer'));
      const row = rows.find(el => {
        const r = el.getBoundingClientRect();
        if (r.height < 20 || r.height > 88 || r.width < 120) return false;
        const t = el.textContent || '';
        return t.includes('溴苯') && (t.includes('Bromobenzene') || t.includes('108-86-1') || t.includes('C6H5Br') || t.includes('C₆H₅Br'));
      }) || rows.find(el => {
        const r = el.getBoundingClientRect();
        if (r.height < 20 || r.height > 88 || r.width < 120) return false;
        return (el.textContent || '').trim().startsWith('溴苯');
      });
      if (!row) return { ok: false };
      row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      return { ok: true, text: (row.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 80) };
    })()`);
    await sleep(850);
    console.log('  [bromobenzene select]', JSON.stringify(picked));
    // Do NOT send Escape here: Escape deselects the newly imported Bromobenzene node!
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
    await clickText(cdp, '工具箱', { exact: true, scope: `document.querySelector('header')` });
    await sleep(250);
    await clickText(cdp, '异构与共振');
    await sleep(200);
    await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
    await sleep(550);
    await clickText(cdp, '构造异构', { scope: `document.querySelector('[role="dialog"]')` });
    await sleep(1300);
    const isoCount = await cdp.evalVal(`(document.querySelector('[role="dialog"]')?.textContent || '').slice(0, 280)`);
    console.log('  [isomer check]', isoCount.replace(/\s+/g, ' '));
    await recordClip(cdp, '06_isomer_c6h5br', 4.14, async (ctx) => {
      for (let i = 1; i <= 24; i++) {
        await ctx.waitUntilVirtual(320 + i * 140);
        const y = Math.round((i / 24) * 620);
        await cdp.evalVal(`(() => {
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return;
          const sc = [dlg, ...Array.from(dlg.querySelectorAll('*'))].find(el => el.scrollHeight > el.clientHeight + 80);
          if (sc) sc.scrollTop = ${y};
        })()`);
      }
    });

    // --- 07: Spectra (四谱总览 -> ¹H NMR) + Stoichiometry ELN ---
    await closeAllOverlays(cdp);
    await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="spec"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="stoich"]')?.click()`);
    await sleep(600);
    await recordClip(cdp, '07_spectra_eln', 4.2, async (ctx) => {
      await ctx.waitUntilVirtual(550);
      await pulseAndClickText(cdp, '四谱总览', { scope: `document.querySelector('[data-dock-slot="right1"]')` });
      await ctx.waitUntilVirtual(2300);
      await pulseAndClickText(cdp, '¹H NMR', { scope: `document.querySelector('[data-dock-slot="right1"]')` });
    });

    // --- 08: Nuclear Chemistry Lab + Periodic Table Heatmap ---
    await closeAllOverlays(cdp);
    await clickText(cdp, '工具箱', { exact: true, scope: `document.querySelector('header')` });
    await sleep(250);
    await clickText(cdp, '核化学');
    await sleep(200);
    await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
    await sleep(700);
    await recordClip(cdp, '08_nuclear_periodic', 5.22, async (ctx) => {
      await ctx.waitUntilVirtual(850);
      await pulseAndClickText(cdp, '226Ra', { scope: `document.querySelector('[role="dialog"]')` });
      await ctx.waitUntilVirtual(1750);
      await pulseAndClickText(cdp, '核素图与结合能曲线', { scope: `document.querySelector('[role="dialog"]')` });
      await ctx.waitUntilVirtual(2950);
      await closeAllOverlays(cdp);
      await sleep(200);
      const tbOk = await clickText(cdp, '工具箱', { exact: true, scope: `document.querySelector('header')` });
      await sleep(400);
      const ptOk = await cdp.evalVal(`(() => {
        const hit = Array.from(document.querySelectorAll('.cb-bauhaus-card button, body button')).find(b => b.offsetParent !== null && (b.textContent || '').includes('元素周期表'));
        if (!hit) return false;
        hit.click();
        return true;
      })()`);
      await sleep(350);
      await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
      await sleep(600);
      const enOk = await pulseAndClickText(cdp, '电负性', { scope: `document.querySelector('[role="dialog"]')` });
      console.log('  [periodic]', JSON.stringify({ tbOk, ptOk, enOk }));
    });

    // --- 09: Right2 Tour (任务 -> AI -> 健康 0 异常) ---
    await closeAllOverlays(cdp);
    await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="compute_card"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="geom_data"]')?.click()`);
    await sleep(500);
    await recordClip(cdp, '09_ai_task_health', 4.8, async (ctx) => {
      await ctx.waitUntilVirtual(1500);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="copilot"]')?.click()`);
      await ctx.waitUntilVirtual(3200);
      await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="health_check"]')?.click()`);
    });

    // --- 10: Single/Multi Adaptive Zero-Gap Drag + Instant Dark Theme Snap ---
    await closeAllOverlays(cdp);
    await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('多栏'))?.click()`);
    await sleep(250);
    await ensureSlots(cdp, ['多功能查看器', '演算与草稿', '实验与筛选']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="health_check"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="geom_data"]')?.click()`);
    await sleep(450);
    await recordClip(cdp, '10_layout_dark', 5.2, async (ctx) => {
      await ctx.waitUntilVirtual(380);
      await cdp.evalVal(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('单栏'));
        if (!btn) return;
        const r = btn.getBoundingClientRect();
        window.__cbPulseAt?.(r.left + r.width / 2, r.top + r.height / 2);
        btn.click();
      })()`);
      await ctx.waitUntilVirtual(950);
      const handle = await cdp.evalVal(`(() => {
        const h = Array.from(document.querySelectorAll('aside.cb-dock-side-shell > div')).find(d => (d.title || '').includes('左右拖动调整单栏宽度'));
        if (!h) return null;
        const r = h.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (handle) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: handle.x, y: handle.y, button: 'left', clickCount: 1 });
        for (let i = 1; i <= 12; i++) {
          await ctx.waitUntilVirtual(1000 + i * 100);
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: handle.x - Math.round((i / 12) * 190), y: handle.y, button: 'left', buttons: 1 });
        }
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: handle.x - 190, y: handle.y, button: 'left', clickCount: 1 });
      }
      await ctx.waitUntilVirtual(2850);
      ctx.pauseCapture();
      await setThemeQuick(cdp, '暗夜');
      for (let w = 0; w < 12; w++) {
        const mode = await cdp.evalVal(`document.documentElement.getAttribute('data-theme-mode')`);
        if (mode === 'dark') break;
        await sleep(150);
      }
      await sleep(250);
      const darkModeNow = await cdp.evalVal(`document.documentElement.getAttribute('data-theme-mode')`);
      console.log('  [dark snap mode]', darkModeNow);
      ctx.resumeCapture();
    });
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
  ctx.fillText('v1.0.0', W / 2 + 190, H / 2 + 28 + (1 - t1) * 14);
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
  ctx.fillText('CARBENE v1.0.0  ·  0' + (idx + 1) + ' / 0' + cards.length, W / 2, H / 2 - 148);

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

async function renderAt(tSec) {
  const globalT = Math.max(0, Math.min(totalSec, tSec));
  let idx = timeline.findIndex((s) => globalT >= s.start && globalT < s.end);
  if (idx === -1) idx = timeline.length - 1;
  const scene = timeline[idx];
  const localT = globalT - scene.start;

  if (scene.kind === 'kinetic_intro') {
    drawPrologue(localT);
  } else if (scene.kind === 'kinetic_metrics') {
    drawMetrics(scene, localT);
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
const syncBgm = (t, allowPlay) => {
  if (!bgm) return;
  if (t < audioDelay) {
    bgm.pause();
    if (bgm.currentTime > 0.05) bgm.currentTime = 0;
    return;
  }
  const target = Math.max(0, t - audioDelay);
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
  const debugPort = 9390 + Math.floor(Math.random() * 400);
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
  const ffArgs = ['-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(FPS), '-i', '-'];
  if (hasBgm) ffArgs.push('-i', bgmFile);
  ffArgs.push(
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17',
    '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  );
  if (hasBgm) {
    if (audioDelayMs > 0) {
      ffArgs.push('-af', `adelay=${audioDelayMs}|${audioDelayMs},apad=whole_dur=${totalSec.toFixed(2)}`);
    }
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
    for (let i = 0; i < 80; i++) {
      if (await cdp.evalVal(`Boolean(window.__promoReady)`)) break;
      await sleep(150);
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
  if (ffmpegBin) await encodeMp4FromCanvas(edgeBin, ffmpegBin);
  else console.log('INFO: ffmpeg not found.');
}

main().catch((err) => {
  console.error('PROMO V2 FAILED:', err);
  process.exit(1);
});
