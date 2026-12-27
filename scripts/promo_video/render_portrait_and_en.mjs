/**
 * Carbene v1.2.3 Dual-Target Promo Engine:
 *   1) Chinese 9:16 Portrait Short Promo (1080×1920, ~38s, forced portrait layout)
 *      -> docs/promo/carbene_promo_portrait_9x16.mp4
 *   2) YouTube English 16:9 1080p Promo (1920×1080, ~70s, English UI)
 *      -> docs/promo/carbene_promo_en_1080p.mp4
 *
 * Zero npm dependencies: Node 22 native fetch + WebSocket -> Headless Edge CDP + Canvas + FFmpeg.
 *
 * Usage:
 *   node scripts/promo_video/render_portrait_and_en.mjs              # render both
 *   node scripts/promo_video/render_portrait_and_en.mjs --portrait   # portrait only
 *   node scripts/promo_video/render_portrait_and_en.mjs --en         # YouTube English only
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
const workspaceRoot = path.resolve(repoRoot, '..', '..');
const distDir = path.join(repoRoot, 'dist');
const fontsDir = path.join(repoRoot, 'public', 'fonts');
const outDir = path.join(repoRoot, 'docs', 'promo');
const bgmFile = path.join(outDir, 'bgm.mp3');

const onlyPortrait = process.argv.includes('--portrait');
const onlyEn = process.argv.includes('--en');
const runPortrait = !onlyEn;
const runEn = !onlyPortrait;
const FPS = 30;

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('ERROR: dist/index.html not found. Run `pnpm build` first.');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.onnx': 'application/octet-stream',
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function findEdgeBinary() {
  const list = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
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
    const r = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r?.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Eval error');
    }
    return r?.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function waitForDebugEndpoint(port) {
  for (let i = 0; i < 80; i++) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json`);
      const list = await resp.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {}
    await sleep(150);
  }
  throw new Error(`Edge CDP did not respond on port ${port}`);
}

async function captureClipFrames(cdp, clipDir, count, intervalMs = 120) {
  fs.mkdirSync(clipDir, { recursive: true });
  const files = [];
  for (let i = 0; i < count; i++) {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
    const name = `f_${String(i).padStart(4, '0')}.jpg`;
    fs.writeFileSync(path.join(clipDir, name), Buffer.from(shot.data, 'base64'));
    files.push(name);
    if (i < count - 1 && intervalMs > 0) await sleep(intervalMs);
  }
  fs.writeFileSync(path.join(clipDir, 'manifest.json'), JSON.stringify({ files }, null, 2));
}

async function importQuery(cdp, query) {
  await cdp.evalVal(`(async () => {
    const inp = document.querySelector('header input[type="text"], header input:not([type])');
    if (!inp) return false;
    inp.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(inp, ${JSON.stringify(query)});
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 120));
    const form = inp.closest('form');
    if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return true;
  })()`);
  await sleep(1200);
}

async function clickButtonByText(cdp, texts) {
  return await cdp.evalVal(`(() => {
    const targets = ${JSON.stringify(texts)};
    const btns = Array.from(document.querySelectorAll('button'));
    for (const t of targets) {
      const b = btns.find(x => (x.textContent || '').trim().includes(t) && x.offsetParent !== null);
      if (b) { b.click(); return t; }
    }
    return null;
  })()`);
}

async function closeModals(cdp) {
  await cdp.evalVal(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  })()`);
  await sleep(250);
}

async function captureTargetClips(edgeBin, target) {
  const { id: targetId, vw, vh, locale, layoutMode, clipsRoot } = target;
  fs.mkdirSync(clipsRoot, { recursive: true });
  const { server, port } = await startStaticServer(distDir);
  const debugPort = 9400 + Math.floor(Math.random() * 250);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `carbene-${targetId}-`));
  console.log(`[${targetId}] Capturing live clips (${vw}×${vh}, locale=${locale}, layout=${layoutMode})...`);

  const edgeProc = spawn(edgeBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    `--window-size=${vw},${vh}`,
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
      width: vw,
      height: vh,
      deviceScaleFactor: 1,
      mobile: layoutMode === 'portrait',
    });
    await sleep(1800);

    // Pre-configure locale, layoutMode & warm-white theme via localStorage, then reload cleanly
    await cdp.evalVal(`(() => {
      localStorage.setItem('carbene_name_display_locale', ${JSON.stringify(locale)});
      localStorage.setItem('carbene_viewport_layout_mode', ${JSON.stringify(layoutMode)});
      localStorage.setItem('carbene_theme_v2', JSON.stringify({ themeId: 'bauhaus-warm', styleTone: 'vivid', uiScale: 1, textScale: 1 }));
    })()`);
    await cdp.send('Page.reload', { ignoreCache: true });
    await sleep(3200);

    // Clip 1: Auto-Predict (Ethyl bromide + Hydroxide -> SN2/E2 or Acetic acid + Ethanol)
    console.log(`  [${targetId}] clip_01_predict`);
    await clickButtonByText(cdp, ['All', '全选']);
    await sleep(250);
    await clickButtonByText(cdp, ['Delete', '删除']);
    await sleep(350);
    await importQuery(cdp, 'C=CC=C');
    await importQuery(cdp, 'C=CC=O');
    await cdp.evalVal(`(() => {
      document.querySelectorAll('button').forEach(b => {
        if ((b.title || '').includes('适应画布')) b.click();
      });
    })()`);
    await sleep(350);
    await clickButtonByText(cdp, ['All', '全选']);
    await sleep(350);
    await captureClipFrames(cdp, path.join(clipsRoot, 'clip_01_predict'), 8, 90);
    await clickButtonByText(cdp, ['Predict', '自动推演']);
    await sleep(1600);
    // Append post-prediction frames
    const c1Dir = path.join(clipsRoot, 'clip_01_predict');
    const c1Prev = JSON.parse(fs.readFileSync(path.join(c1Dir, 'manifest.json'), 'utf8')).files;
    for (let k = 0; k < 14; k++) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      const name = `f_${String(c1Prev.length).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(c1Dir, name), Buffer.from(shot.data, 'base64'));
      c1Prev.push(name);
      await sleep(110);
    }
    fs.writeFileSync(path.join(c1Dir, 'manifest.json'), JSON.stringify({ files: c1Prev }, null, 2));

    // Clip 2: Publication-grade 2D (Azulene exact 288°/308.6° pi + 7-oxabicyclo[2.2.1]heptane Rust IUPAC)
    console.log(`  [${targetId}] clip_02_2d_pi`);
    await clickButtonByText(cdp, ['All', '全选']);
    await sleep(200);
    await clickButtonByText(cdp, ['Delete', '删除']);
    await sleep(300);
    await importQuery(cdp, 'c1ccc2cccc2cc1'); // Azulene
    await importQuery(cdp, 'C1CC2CCC1O2');    // 7-oxabicyclo[2.2.1]heptane
    await importQuery(cdp, '[CH2+]C=C');      // Allyl cation
    await cdp.evalVal(`(() => {
      document.querySelectorAll('button').forEach(b => {
        if ((b.title || '').includes('适应画布')) b.click();
      });
    })()`);
    await sleep(800);
    await captureClipFrames(cdp, path.join(clipsRoot, 'clip_02_2d_pi'), 18, 120);

    // Clip 3: Retrosynthesis Planner
    console.log(`  [${targetId}] clip_03_retro`);
    await clickButtonByText(cdp, ['All', '全选']);
    await sleep(180);
    await clickButtonByText(cdp, ['Delete', '删除']);
    await sleep(250);
    await importQuery(cdp, 'CC(=O)Oc1ccccc1C(=O)O'); // Aspirin
    await sleep(600);
    await clickButtonByText(cdp, ['Toolbox', '工具箱']);
    await sleep(350);
    await clickButtonByText(cdp, ['Retrosynthesis', '逆合成']);
    await sleep(900);
    await captureClipFrames(cdp, path.join(clipsRoot, 'clip_03_retro'), 16, 120);
    await closeModals(cdp);

    // Clip 4: Macro Lab + Periodic Table
    console.log(`  [${targetId}] clip_04_labs`);
    await clickButtonByText(cdp, ['Toolbox', '工具箱']);
    await sleep(300);
    await clickButtonByText(cdp, ['Macro Lab', '宏观实验']);
    await sleep(900);
    await captureClipFrames(cdp, path.join(clipsRoot, 'clip_04_labs'), 10, 120);
    await closeModals(cdp);
    await clickButtonByText(cdp, ['Toolbox', '工具箱']);
    await sleep(300);
    await clickButtonByText(cdp, ['Periodic Table', '元素周期表']);
    await sleep(800);
    const c4Dir = path.join(clipsRoot, 'clip_04_labs');
    const c4Prev = JSON.parse(fs.readFileSync(path.join(c4Dir, 'manifest.json'), 'utf8')).files;
    for (let k = 0; k < 10; k++) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      const name = `f_${String(c4Prev.length).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(c4Dir, name), Buffer.from(shot.data, 'base64'));
      c4Prev.push(name);
      await sleep(110);
    }
    fs.writeFileSync(path.join(c4Dir, 'manifest.json'), JSON.stringify({ files: c4Prev }, null, 2));
    await closeModals(cdp);

    // Clip 5: Settings (Top-pinned Interface Language & Screen Layout) + Dark Theme
    console.log(`  [${targetId}] clip_05_theme`);
    await clickButtonByText(cdp, ['Settings', '设置']);
    await sleep(600);
    await captureClipFrames(cdp, path.join(clipsRoot, 'clip_05_theme'), 10, 110);
    await clickButtonByText(cdp, ['暗夜', 'Dark', '夜间', '包豪斯夜']);
    await sleep(450);
    await closeModals(cdp);
    await sleep(400);
    const c5Dir = path.join(clipsRoot, 'clip_05_theme');
    const c5Prev = JSON.parse(fs.readFileSync(path.join(c5Dir, 'manifest.json'), 'utf8')).files;
    for (let k = 0; k < 10; k++) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      const name = `f_${String(c5Prev.length).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(c5Dir, name), Buffer.from(shot.data, 'base64'));
      c5Prev.push(name);
      await sleep(110);
    }
    fs.writeFileSync(path.join(c5Dir, 'manifest.json'), JSON.stringify({ files: c5Prev }, null, 2));
  } finally {
    if (cdp) cdp.close();
    try { edgeProc.kill(); } catch {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

function buildCompositorHtml(spec) {
  const { width, height, clipsRelPrefix, scenes, brand, isPortrait } = spec;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @font-face { font-family: 'Sarasa'; src: url('/fonts/SarasaGothicSC-Regular.woff2') format('woff2'); font-weight: 400; }
  @font-face { font-family: 'Sarasa'; src: url('/fonts/SarasaGothicSC-Bold.woff2') format('woff2'); font-weight: 700; }
  html, body { margin: 0; padding: 0; background: #0f172a; overflow: hidden; }
  canvas { display: block; width: ${width}px; height: ${height}px; }
</style>
</head>
<body>
<canvas id="stage" width="${width}" height="${height}"></canvas>
<script>
const W = ${width};
const H = ${height};
const IS_PORTRAIT = ${isPortrait ? 'true' : 'false'};
const BRAND = ${JSON.stringify(brand)};
const SCENES = ${JSON.stringify(scenes)};
const CLIPS_PREFIX = ${JSON.stringify(clipsRelPrefix)};
const ctx = document.getElementById('stage').getContext('2d');
const clipCache = new Map();

async function loadImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = url;
  });
}

async function preloadAll() {
  try { await document.fonts.ready; } catch {}
  for (const s of SCENES) {
    if (s.clipId && !clipCache.has(s.clipId)) {
      const mf = await (await fetch(CLIPS_PREFIX + '/' + s.clipId + '/manifest.json')).json();
      const imgs = [];
      for (const f of mf.files) {
        imgs.push(await loadImage(CLIPS_PREFIX + '/' + s.clipId + '/' + f));
      }
      clipCache.set(s.clipId, imgs);
    }
  }
  window.__ready = true;
}

function easeOutCubic(x) { return 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3); }

function drawCard(x, y, w, h, fill, border, lineW = 3) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = lineW;
    ctx.strokeRect(x, y, w, h);
  }
}

function drawWrappedText(text, x, y, maxW, lineH, align = 'left') {
  ctx.textAlign = align;
  const words = text.includes(' ') ? text.split(' ') : Array.from(text);
  const sep = text.includes(' ') ? ' ' : '';
  let line = '';
  let cy = y;
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + sep + words[i] : words[i];
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, cy);
      line = words[i];
      cy += lineH;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy);
}

function renderIntro(p) {
  ctx.fillStyle = '#F7F3EA';
  ctx.fillRect(0, 0, W, H);
  const e = easeOutCubic(Math.min(1, p * 2.2));
  // Bauhaus geometric accents
  ctx.fillStyle = '#C8231B';
  ctx.fillRect(0, 0, IS_PORTRAIT ? W : 28, IS_PORTRAIT ? 24 : H);
  ctx.fillStyle = '#1446A0';
  ctx.fillRect(W - (IS_PORTRAIT ? 180 : 220) * e, IS_PORTRAIT ? 180 : 72, (IS_PORTRAIT ? 140 : 180) * e, 16);
  ctx.fillStyle = '#EAB308';
  ctx.fillRect(IS_PORTRAIT ? 72 : 120, H - (IS_PORTRAIT ? 280 : 140), 120 * e, 16);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#111827';
  ctx.font = '700 ' + (IS_PORTRAIT ? 112 : 128) + 'px Sarasa, sans-serif';
  ctx.fillText(BRAND.name, W / 2, H * (IS_PORTRAIT ? 0.40 : 0.44) + (1 - e) * 32);

  // Version pill
  const pillW = IS_PORTRAIT ? 220 : 200;
  const pillH = 52;
  drawCard(W / 2 - pillW / 2, H * (IS_PORTRAIT ? 0.44 : 0.49), pillW, pillH, '#C8231B', '#111827', 3);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px Sarasa, monospace';
  ctx.fillText(BRAND.version, W / 2, H * (IS_PORTRAIT ? 0.44 : 0.49) + 36);

  ctx.fillStyle = '#1E293B';
  ctx.font = '700 ' + (IS_PORTRAIT ? 44 : 42) + 'px Sarasa, sans-serif';
  drawWrappedText(BRAND.tagline, W / 2, H * (IS_PORTRAIT ? 0.54 : 0.62), W - 140, IS_PORTRAIT ? 60 : 56, 'center');

  ctx.fillStyle = '#475569';
  ctx.font = '400 ' + (IS_PORTRAIT ? 28 : 26) + 'px Sarasa, sans-serif';
  drawWrappedText(BRAND.subtitle, W / 2, H * (IS_PORTRAIT ? 0.64 : 0.72), W - 160, 40, 'center');
}

function renderMetrics(s, p) {
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#C8231B';
  ctx.fillRect(0, 0, W, 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 24px Sarasa, monospace';
  ctx.fillText(s.badge || 'ARCHITECTURE', 96, 110);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 54px Sarasa, sans-serif';
  ctx.fillText(s.title, 96, 178);

  const items = s.items || [];
  const cols = IS_PORTRAIT ? 1 : 2;
  const cardW = IS_PORTRAIT ? W - 140 : (W - 240) / 2;
  const cardH = IS_PORTRAIT ? 280 : 320;
  items.forEach((it, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = (IS_PORTRAIT ? 70 : 96) + col * (cardW + 48);
    const y = (IS_PORTRAIT ? 260 : 240) + row * (cardH + 36);
    const e = easeOutCubic(Math.min(1, p * 2.5 - idx * 0.12));
    ctx.save();
    ctx.globalAlpha = Math.max(0, e);
    drawCard(x, y + (1 - e) * 20, cardW, cardH, it.dark ? '#1E293B' : '#F7F3EA', it.accent, 4);
    ctx.fillStyle = it.accent;
    ctx.fillRect(x, y + (1 - e) * 20, 14, cardH);
    ctx.fillStyle = it.dark ? '#F8FAFC' : '#0F172A';
    ctx.font = '700 56px Sarasa, monospace';
    ctx.fillText(it.value, x + 40, y + (1 - e) * 20 + 96);
    ctx.fillStyle = it.accent;
    ctx.font = '700 28px Sarasa, sans-serif';
    ctx.fillText(it.label, x + 40, y + (1 - e) * 20 + 148);
    ctx.fillStyle = it.dark ? '#CBD5E1' : '#334155';
    ctx.font = '400 24px Sarasa, sans-serif';
    drawWrappedText(it.desc, x + 40, y + (1 - e) * 20 + 198, cardW - 72, 34, 'left');
    ctx.restore();
  });
}

function renderLiveClip(s, p) {
  ctx.fillStyle = '#F7F3EA';
  ctx.fillRect(0, 0, W, H);
  const accent = s.accent || '#C8231B';
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 10);

  const imgs = clipCache.get(s.clipId) || [];
  const img = imgs.length ? imgs[Math.min(imgs.length - 1, Math.floor(p * imgs.length))] : null;

  if (IS_PORTRAIT) {
    // Top safe header (Douyin/Xiaohongshu safe zone starts ~120px down)
    ctx.textAlign = 'left';
    drawCard(56, 118, 220, 40, accent, null);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px Sarasa, monospace';
    ctx.fillText(s.badge || 'LIVE', 72, 146);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 44px Sarasa, sans-serif';
    drawWrappedText(s.title, 56, 214, W - 112, 54, 'left');

    // Frame area
    const fx = 54, fy = 296, fw = W - 108, fh = 1240;
    drawCard(fx - 4, fy - 4, fw + 8, fh + 8, '#0F172A', '#1E293B', 4);
    if (img) {
      const scale = Math.min(fw / img.width, fh / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      ctx.drawImage(img, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
    }

    // Bottom caption bar (above Douyin bottom safe zone ~260px)
    drawCard(54, 1564, W - 108, 128, '#111827', accent, 3);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '400 28px Sarasa, sans-serif';
    drawWrappedText(s.subtitle, 80, 1612, W - 160, 40, 'left');
  } else {
    // 16:9 Studio Frame
    ctx.textAlign = 'left';
    drawCard(64, 28, 210, 34, accent, null);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 18px Sarasa, monospace';
    ctx.fillText(s.badge || 'LIVE DEMO', 78, 51);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 32px Sarasa, sans-serif';
    ctx.fillText(s.title, 294, 56);

    const fx = 64, fy = 82, fw = W - 128, fh = 884;
    drawCard(fx - 3, fy - 3, fw + 6, fh + 6, '#0F172A', '#1E293B', 3);
    if (img) {
      const scale = Math.min(fw / img.width, fh / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      ctx.drawImage(img, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
    }

    // Subtitle bar
    drawCard(64, 986, W - 128, 66, '#111827', accent, 2);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '400 24px Sarasa, sans-serif';
    ctx.fillText(s.subtitle, 88, 1028);
  }
}

function renderClosing(p) {
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, W, H);
  const e = easeOutCubic(Math.min(1, p * 2.2));
  ctx.fillStyle = '#C8231B';
  ctx.fillRect(0, 0, W, 16);
  ctx.fillStyle = '#1446A0';
  ctx.fillRect(0, H - 16, W, 16);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 ' + (IS_PORTRAIT ? 96 : 112) + 'px Sarasa, sans-serif';
  ctx.fillText(BRAND.name + ' ' + BRAND.version, W / 2, H * (IS_PORTRAIT ? 0.38 : 0.40) + (1 - e) * 24);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 ' + (IS_PORTRAIT ? 38 : 38) + 'px Sarasa, sans-serif';
  drawWrappedText(BRAND.tagline, W / 2, H * (IS_PORTRAIT ? 0.47 : 0.51), W - 140, 52, 'center');

  const boxW = IS_PORTRAIT ? 760 : 720;
  const boxH = IS_PORTRAIT ? 130 : 108;
  const bx = W / 2 - boxW / 2;
  const by = H * (IS_PORTRAIT ? 0.55 : 0.58);
  drawCard(bx, by, boxW, boxH, '#1E293B', '#C8231B', 3);
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 ' + (IS_PORTRAIT ? 32 : 30) + 'px Sarasa, monospace';
  ctx.fillText(BRAND.url + '   ·   ' + BRAND.webUrl, W / 2, by + (IS_PORTRAIT ? 56 : 46));
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 ' + (IS_PORTRAIT ? 24 : 22) + 'px Sarasa, sans-serif';
  ctx.fillText(BRAND.platforms, W / 2, by + (IS_PORTRAIT ? 102 : 84));

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 22px Sarasa, monospace';
  ctx.fillText(BRAND.license, W / 2, H * (IS_PORTRAIT ? 0.72 : 0.80));
}

window.__renderAt = async (t) => {
  let acc = 0;
  let cur = SCENES[SCENES.length - 1];
  let localP = 1;
  for (const s of SCENES) {
    if (t >= acc && t < acc + s.durationSec) {
      cur = s;
      localP = (t - acc) / Math.max(0.001, s.durationSec);
      break;
    }
    acc += s.durationSec;
  }
  if (cur.kind === 'intro') renderIntro(localP);
  else if (cur.kind === 'metrics') renderMetrics(cur, localP);
  else if (cur.kind === 'closing') renderClosing(localP);
  else renderLiveClip(cur, localP);
};

preloadAll();
</script>
</body>
</html>`;
}

async function encodeSpecToMp4(edgeBin, ffmpegBin, spec) {
  const { width, height, htmlName, mp4Path, copyToRootPath, scenes } = spec;
  const htmlPath = path.join(outDir, htmlName);
  fs.writeFileSync(htmlPath, buildCompositorHtml(spec), 'utf8');

  const totalSec = scenes.reduce((s, x) => s + x.durationSec, 0);
  const totalFrames = Math.round(totalSec * FPS);
  const hasBgm = fs.existsSync(bgmFile);

  const { server, port } = await startStaticServer(outDir, { '/fonts/': fontsDir });
  const debugPort = 9750 + Math.floor(Math.random() * 200);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `carbene-enc-${spec.id}-`));
  console.log(`[${spec.id}] Encoding ${totalFrames} frames (${totalSec.toFixed(1)}s @ ${FPS}fps, ${width}×${height}) -> ${path.basename(mp4Path)}`);

  const edgeProc = spawn(edgeBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    `--window-size=${width},${height}`,
    `http://127.0.0.1:${port}/${htmlName}`,
  ], { stdio: 'ignore' });

  const ffArgs = ['-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(FPS), '-i', '-'];
  if (hasBgm) {
    ffArgs.push('-stream_loop', '1', '-i', bgmFile);
  }
  ffArgs.push(
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19',
    '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  );
  if (hasBgm) {
    const fadeStart = Math.max(0, totalSec - 2.2).toFixed(2);
    ffArgs.push('-af', `apad=whole_dur=${totalSec.toFixed(2)},afade=t=out:st=${fadeStart}:d=2.2`);
    ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-t', totalSec.toFixed(2));
  }
  ffArgs.push('-movflags', '+faststart', mp4Path);

  const ffProc = spawn(ffmpegBin, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffErr = '';
  ffProc.stderr.on('data', (c) => { ffErr = (ffErr + c.toString()).slice(-2000); });

  let cdp;
  try {
    const page = await waitForDebugEndpoint(debugPort);
    cdp = new CdpClient(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/${htmlName}` });
    for (let i = 0; i < 120; i++) {
      const ok = await cdp.evalVal(`Boolean(window.__ready)`);
      if (ok) break;
      await sleep(150);
    }
    for (let f = 0; f < totalFrames; f++) {
      const t = f / FPS;
      const dataUrl = await cdp.evalVal(
        `(async () => { await window.__renderAt(${t.toFixed(4)}); return document.getElementById('stage').toDataURL('image/jpeg', 0.94); })()`
      );
      const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
      if (!ffProc.stdin.write(buf)) await once(ffProc.stdin, 'drain');
      if ((f + 1) % 240 === 0 || f + 1 === totalFrames) {
        console.log(`  [${spec.id}] frame ${f + 1}/${totalFrames} (${Math.round(((f + 1) / totalFrames) * 100)}%)`);
      }
    }
    ffProc.stdin.end();
    const [code] = await once(ffProc, 'close');
    if (code !== 0) throw new Error(`ffmpeg exit ${code}: ${ffErr}`);
    if (copyToRootPath) {
      fs.copyFileSync(mp4Path, copyToRootPath);
    }
    const sz = (fs.statSync(mp4Path).size / (1024 * 1024)).toFixed(2);
    console.log(`[${spec.id}] DONE: ${mp4Path} (${sz} MB)`);
  } finally {
    if (cdp) cdp.close();
    try { edgeProc.kill(); } catch {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  const edgeBin = findEdgeBinary();
  const ffmpegBin = findFfmpegBinary();
  if (!edgeBin) throw new Error('Edge/Chrome not found');
  if (!ffmpegBin) throw new Error('ffmpeg not found');

  if (runPortrait) {
    const clipsRoot = path.join(outDir, 'clips_portrait');
    await captureTargetClips(edgeBin, {
      id: 'portrait',
      vw: 900,
      vh: 1360,
      locale: 'zh',
      layoutMode: 'portrait',
      clipsRoot,
    });
    await encodeSpecToMp4(edgeBin, ffmpegBin, {
      id: 'portrait',
      width: 1080,
      height: 1920,
      isPortrait: true,
      htmlName: 'promo_portrait_player.html',
      clipsRelPrefix: '/clips_portrait',
      mp4Path: path.join(outDir, 'carbene_promo_portrait_9x16.mp4'),
      copyToRootPath: path.join(workspaceRoot, 'Carbene-v1.2.3-promo-portrait-9x16.mp4'),
      brand: {
        name: 'Carbene',
        version: 'v1.2.3',
        tagline: '把整座化学实验室，装进一个本地窗口',
        subtitle: '纯 Rust 图引擎 · 确定性 IUPAC · 2D/3D · 56.7 万离线库',
        url: 'github.com/Moscenk/Carbene',
        webUrl: 'carbene.pages.dev',
        platforms: 'Windows · macOS · Linux · Android · Web',
        license: '开源免费 · 本地优先 · AGPL-3.0',
      },
      scenes: [
        { kind: 'intro', durationSec: 2.8 },
        {
          kind: 'live',
          clipId: 'clip_01_predict',
          durationSec: 7.5,
          badge: '纯 RUST 图引擎',
          title: '多选反应物 · 一键自动推演',
          subtitle: '8 大守恒基元算子 + 2 步缩合涌现 · 自动生成产物与 ΔG / ΔG‡ 动力学评估',
          accent: '#C8231B',
        },
        {
          kind: 'live',
          clipId: 'clip_02_2d_pi',
          durationSec: 7.0,
          badge: '出版级 2D + IUPAC',
          title: '薁精确大 Π 弧 · 桥环确定性命名',
          subtitle: '360°×k/N 精确内切圆弧（288° / 308.6°）· 纯 Rust Von Baeyer 桥环系统命名',
          accent: '#1446A0',
        },
        {
          kind: 'live',
          clipId: 'clip_03_retro',
          durationSec: 6.5,
          badge: '逆合成规划',
          title: '多步逆合成树 · 一键铺开路线',
          subtitle: '支持最高 10 步递归断键分析，自动评估商业可购原料与正向合成路线',
          accent: '#0D9488',
        },
        {
          kind: 'live',
          clipId: 'clip_04_labs',
          durationSec: 6.5,
          badge: '实验室矩阵',
          title: '宏观烧瓶仿真 · 交互元素周期表',
          subtitle: 'Eyring ODE 实时温升/转化率曲线 · 118 元素多维电负性与轨道档案',
          accent: '#C25E00',
        },
        {
          kind: 'live',
          clipId: 'clip_05_theme',
          durationSec: 5.0,
          badge: '双语 · 竖屏 · 主题',
          title: '中英双语瞬切 · 6 套包豪斯主题',
          subtitle: '竖屏紧凑布局原生适配 · 浅色暖白与暗夜模式实时切换',
          accent: '#6D28D9',
        },
        { kind: 'closing', durationSec: 4.7 },
      ],
    });
  }

  if (runEn) {
    const clipsRoot = path.join(outDir, 'clips_en');
    await captureTargetClips(edgeBin, {
      id: 'en',
      vw: 1760,
      vh: 920,
      locale: 'en',
      layoutMode: 'landscape',
      clipsRoot,
    });
    await encodeSpecToMp4(edgeBin, ffmpegBin, {
      id: 'en',
      width: 1920,
      height: 1080,
      isPortrait: false,
      htmlName: 'promo_en_player.html',
      clipsRelPrefix: '/clips_en',
      mp4Path: path.join(outDir, 'carbene_promo_en_1080p.mp4'),
      copyToRootPath: path.join(workspaceRoot, 'Carbene-v1.2.3-promo-en-1080p.mp4'),
      brand: {
        name: 'Carbene',
        version: 'v1.2.3',
        tagline: 'An Open-Source, Local-First Chemistry Workbench',
        subtitle: 'Pure-Rust Graph Reaction Engine · Deterministic IUPAC 2013 · 2D/3D · Macro Lab · 567K Offline DB',
        url: 'github.com/Moscenk/Carbene',
        webUrl: 'carbene.pages.dev',
        platforms: 'Windows · macOS · Linux · Android · WebAssembly',
        license: '100% Open Source · Local-First · Zero Python Runtime · AGPL-3.0',
      },
      scenes: [
        { kind: 'intro', durationSec: 3.5 },
        {
          kind: 'metrics',
          durationSec: 6.5,
          badge: 'PURE-RUST ARCHITECTURE',
          title: 'Built for Deterministic Chemistry — Zero Cloud Lock-in',
          items: [
            { value: 'chem-core', label: '8-Channel Graph Reaction Engine', desc: 'Proton transfer, Lewis adduct, SN2, E2, electrophilic addition, Diels–Alder & 2-step condensation.', accent: '#C8231B', dark: true },
            { value: 'IUPAC 2013', label: 'Pure-Rust Deterministic Namer', desc: 'Von Baeyer bridged bicyclics, oxa/aza/thia replacement, heterocycles & acyclic priority chains.', accent: '#1446A0', dark: false },
            { value: '567,468', label: 'Offline Compounds (< 1 ms)', desc: 'Embedded mmap SQLite + 12 thermodynamic & spectral tables, working fully offline.', accent: '#0D9488', dark: false },
            { value: '0.10L̄ · 1px', label: 'Publication-Grade 2D & 3D', desc: 'Exact 360°×k/N delocalized π arcs, Clar open-shell diradicals, R/S/E/Z/P/M & 3D conformers.', accent: '#6D28D9', dark: true },
          ],
        },
        {
          kind: 'live',
          clipId: 'clip_01_predict',
          durationSec: 11.5,
          badge: 'AUTO-PREDICT',
          title: 'One-Click Reaction Prediction with Conservation Verification',
          subtitle: 'Select reactants and click Predict — pure-Rust graph engine computes products, ΔG & ΔG‡ barriers.',
          accent: '#C8231B',
        },
        {
          kind: 'live',
          clipId: 'clip_02_2d_pi',
          durationSec: 11.5,
          badge: '2D RENDER & IUPAC',
          title: 'Exact 360°×k/N Delocalized π Arcs & Von Baeyer Bicyclic Naming',
          subtitle: 'Azulene 288° / 308.6° tangent arcs, 7-oxabicyclo[2.2.1]heptane deterministic naming & allyl π systems.',
          accent: '#1446A0',
        },
        {
          kind: 'live',
          clipId: 'clip_03_retro',
          durationSec: 10.5,
          badge: 'RETROSYNTHESIS',
          title: 'Multi-Step Retrosynthesis Planner (Up to 10-Step Trees)',
          subtitle: 'Recursive strategic bond disconnections with commercial building-block pricing and forward route expansion.',
          accent: '#0D9488',
        },
        {
          kind: 'live',
          clipId: 'clip_04_labs',
          durationSec: 11.0,
          badge: 'INTERACTIVE LABS',
          title: 'Macro Lab Kinetics Simulator & 118-Element Periodic Table',
          subtitle: 'Eyring ODE conversion, adiabatic T(t) & gas evolution curves alongside multi-property periodic heatmaps.',
          accent: '#C25E00',
        },
        {
          kind: 'live',
          clipId: 'clip_05_theme',
          durationSec: 9.5,
          badge: 'BILINGUAL & THEMES',
          title: 'Instant English/Chinese UI, Portrait Layout & 6 Bauhaus Themes',
          subtitle: 'Switch interface language, screen layout, and light/dark palettes in one click.',
          accent: '#6D28D9',
        },
        { kind: 'closing', durationSec: 6.0 },
      ],
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
