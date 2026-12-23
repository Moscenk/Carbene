/**
 * Carbene 可复用声明式 1080p 宣传片渲染引擎（v1.0.0 帧精确管线）
 *
 * 特点：
 *  - 零 npm 第三方依赖（Node 22 原生 fetch + WebSocket 驱动 Headless Edge CDP）
 *  - 读取 dist/ 与 scripts/promo_video/scenes.json，自动抓帧并生成独立 Canvas 播放器
 *  - 自动探测 ffmpeg（支持 PATH 与 FormatFactory 内置 ffmpeg 7.1），直接将带完整
 *    Ken Burns 运镜、包豪斯转场、节拍脉冲、Sarasa 中英字幕与 :CH2 矢量片尾卡的帧流
 *    管道编码进 H.264/AAC MP4（含背景音乐混流与 faststart）
 *
 * 用法：
 *   node scripts/promo_video/render_promo.mjs
 *   node scripts/promo_video/render_promo.mjs --skip-capture   # 仅重渲播放器与 MP4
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
const framesDir = path.join(outDir, 'frames');
const scenesConfig = JSON.parse(fs.readFileSync(path.join(scriptDir, 'scenes.json'), 'utf8'));
const skipCapture = process.argv.includes('--skip-capture');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('ERROR: dist/index.html not found. Please run `pnpm build` first.');
  process.exit(1);
}

fs.mkdirSync(framesDir, { recursive: true });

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
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function findEdgeBinary() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function findFfmpegBinary() {
  const envPath = process.env.FFMPEG_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;
  const pathCheck = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (pathCheck.status === 0) return 'ffmpeg';
  const candidates = [
    'C:\\Program Files (x86)\\FormatFactory\\ffmpeg.exe',
    'C:\\Program Files\\FormatFactory\\ffmpeg.exe',
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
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
    await sleep(250);
  }
  throw new Error('Timed out waiting for Headless Edge CDP endpoint');
}

async function runSceneAction(cdp, action) {
  const clickText = async (needle, exact = false, scope = 'document') => {
    await cdp.evalVal(`(() => {
      const root = ${scope};
      if (!root) return false;
      const els = Array.from(root.querySelectorAll('button, [role="button"]'));
      const hit = els.find(b => {
        if (b.offsetParent === null) return false;
        const txt = (b.textContent || '').trim();
        return ${exact ? `txt === ${JSON.stringify(needle)}` : `txt.includes(${JSON.stringify(needle)})`};
      });
      if (hit) { hit.click(); return true; }
      return false;
    })()`);
  };

  const closeOverlays = async () => {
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
      await sleep(160);
    }
    // Dismiss any open fixed toolbox popover by clicking canvas corner
    await cdp.evalVal(`document.querySelector('header')?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
    await sleep(120);
  };

  const ensureFlagship = async () => {
    const hasNodes = await cdp.evalVal(`document.querySelectorAll('main div.cursor-grab').length >= 3`);
    if (!hasNodes) {
      await clickText('旗舰教学关');
      await sleep(1400);
    }
  };

  const ensureSlotOpen = async (labels) => {
    await clickText('组件', true, `document.querySelector('header')`);
    await sleep(220);
    await cdp.evalVal(`(() => {
      const menu = Array.from(document.querySelectorAll('div[style*="fixed"]')).find(d => d.textContent.includes('重置宽度'));
      if (!menu) return;
      for (const label of ${JSON.stringify(labels)}) {
        const row = Array.from(menu.querySelectorAll('button')).find(b => b.textContent.includes(label) && b.textContent.trim().endsWith('关'));
        row?.click();
      }
    })()`);
    await sleep(280);
    await cdp.evalVal(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(200);
  };

  const setTheme = async (themeLabel) => {
    await closeOverlays();
    await clickText('设置', true, `document.querySelector('header')`);
    await sleep(400);
    await cdp.evalVal(`(() => {
      const dlg = document.querySelector('[role="dialog"]');
      if (!dlg) return;
      const btn = Array.from(dlg.querySelectorAll('button')).find(b => (b.textContent || '').trim().includes(${JSON.stringify(themeLabel)}));
      btn?.click();
    })()`);
    await sleep(350);
  };

  const exitEditorIfNeeded = async () => {
    await cdp.evalVal(`(() => {
      const back = Array.from(document.querySelectorAll('button')).find(b => {
        const t = (b.textContent || '').trim();
        return (t.includes('返回画布') || t.includes('完成并返回')) && b.offsetParent !== null;
      });
      back?.click();
    })()`);
    await sleep(300);
  };

  const type = action?.type || 'default';

  if (type === 'workbench_light') {
    await exitEditorIfNeeded();
    await closeOverlays();
    await ensureFlagship();
    await setTheme('暖白');
    await closeOverlays();
    await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('多栏'))?.click()`);
    await sleep(250);
    await ensureSlotOpen(['多功能查看器', '演算与草稿', '实验与筛选']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="health_check"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="geom_data"]')?.click()`);
    await sleep(900);
  } else if (type === 'workbench_dark') {
    await exitEditorIfNeeded();
    await ensureFlagship();
    await setTheme('暗夜');
    await closeOverlays();
    await sleep(700);
  } else if (type === 'rxn_anim_3d') {
    await exitEditorIfNeeded();
    await setTheme('暖白');
    await closeOverlays();
    await ensureFlagship();
    await ensureSlotOpen(['多功能查看器']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
    await sleep(350);
    await cdp.evalVal(`Array.from(document.querySelectorAll('[aria-label="3D 视图模式"] button')).find(b => b.textContent.includes('反应动画'))?.click()`);
    await sleep(1600);
  } else if (type === 'reaction_detail') {
    await exitEditorIfNeeded();
    await closeOverlays();
    await ensureFlagship();
    await ensureSlotOpen(['多功能查看器']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="reaction"]')?.click()`);
    await sleep(750);
    await cdp.evalVal(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === '详情' && b.offsetParent !== null);
      btn?.click();
    })()`);
    await sleep(800);
  } else if (type === 'encyclopedia_atlas') {
    await exitEditorIfNeeded();
    await closeOverlays();
    await clickText('百科图谱');
    for (let i = 0; i < 12; i++) {
      await sleep(220);
      const ok = await cdp.evalVal(`Boolean(document.querySelector('svg[aria-label*="2D 结构式"]'))`);
      if (ok) break;
    }
    await sleep(350);
  } else if (type === 'editor_2d') {
    await closeOverlays();
    await ensureFlagship();
    await cdp.evalVal(`(() => {
      const nodes = Array.from(document.querySelectorAll('main div.cursor-grab'));
      const pick = nodes.find(n => (n.textContent || '').includes('丁烯')) || nodes.find(n => (n.textContent || '').includes('氯仿')) || nodes[0];
      pick?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    })()`);
    await sleep(1000);
  } else if (type === 'isomer_enum') {
    await exitEditorIfNeeded();
    await closeOverlays();
    await clickText('工具箱', true, `document.querySelector('header')`);
    await sleep(250);
    await clickText('异构与共振');
    await sleep(600);
    await cdp.evalVal(`(() => {
      const dlg = document.querySelector('[role="dialog"]');
      const tab = Array.from(dlg?.querySelectorAll('button') || []).find(b => (b.textContent || '').includes('构造异构'));
      tab?.click();
    })()`);
    await sleep(1200);
  } else if (type === 'macro_lab') {
    await exitEditorIfNeeded();
    await closeOverlays();
    await ensureFlagship();
    await clickText('工具箱', true, `document.querySelector('header')`);
    await sleep(250);
    await clickText('宏观实验');
    await sleep(200);
    await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
    await sleep(950);
  } else if (type === 'nuclear_lab') {
    await exitEditorIfNeeded();
    await closeOverlays();
    await clickText('工具箱', true, `document.querySelector('header')`);
    await sleep(250);
    await clickText('核化学');
    await sleep(200);
    await cdp.evalVal(`document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
    await sleep(900);
  } else if (type === 'ai_and_task') {
    await exitEditorIfNeeded();
    await closeOverlays();
    await ensureFlagship();
    await ensureSlotOpen(['多功能查看器', '演算与草稿']);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="3d"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="compute_card"]')?.click()`);
    await sleep(800);
  } else if (type === 'open_theme') {
    await exitEditorIfNeeded();
    await setTheme('暖白');
    await sleep(450);
    await cdp.evalVal(`(() => {
      const dlg = document.querySelector('[role="dialog"]');
      const el = Array.from(dlg?.querySelectorAll('*') || []).find(e => e.textContent?.trim() === '自定义配色');
      el?.scrollIntoView({ block: 'start' });
    })()`);
    await sleep(350);
  } else if (type === 'single_col_layout') {
    await exitEditorIfNeeded();
    await closeOverlays();
    await ensureFlagship();
    await cdp.evalVal(`Array.from(document.querySelectorAll('button')).find(b => (b.title || '').includes('单栏'))?.click()`);
    await sleep(450);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right1"] [data-slot-tab="reaction"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="right2"] [data-slot-tab="health_check"]')?.click()`);
    await cdp.evalVal(`document.querySelector('[data-dock-slot="bottom1"] [data-slot-tab="geom_data"]')?.click()`);
    await sleep(750);
  }
}

function buildPromoPlayerHtml(config) {
  const embeddedConfig = JSON.stringify(config, null, 2);
  const audioFile = config.audio?.file ? `./${config.audio.file}` : '';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${config.title}</title>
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
    background: #111111;
    color: #F5F5F0;
    font-family: 'Sarasa UI SC', 'Microsoft YaHei', sans-serif;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 20px;
    gap: 14px;
  }
  .stage-wrap {
    width: min(1280px, 96vw);
    aspect-ratio: 16 / 9;
    border: 2px solid #2A2A28;
    background: #0A0A0A;
    box-shadow: 0 24px 60px rgba(0,0,0,0.55);
  }
  canvas { width: 100%; height: 100%; display: block; }
  .controls {
    width: min(1280px, 96vw);
    display: flex;
    align-items: center;
    gap: 10px;
    background: #181715;
    border: 1px solid #302E2A;
    padding: 10px 14px;
    font-size: 13px;
  }
  button {
    background: #FFFFFF;
    color: #181715;
    border: none;
    padding: 6px 14px;
    font-weight: 700;
    font-family: inherit;
    cursor: pointer;
  }
  button.primary { background: #C8231B; color: #FFFFFF; }
  input[type=range] { flex: 1; accent-color: #C8231B; }
  .meta { font-variant-numeric: tabular-nums; color: #B5B0A6; min-width: 112px; text-align: right; }
</style>
</head>
<body>
  <div class="stage-wrap">
    <canvas id="stage" width="1920" height="1080"></canvas>
  </div>
  <div class="controls">
    <button id="playBtn">播放</button>
    <button id="restartBtn">重播</button>
    <input id="scrub" type="range" min="0" max="1000" value="0" />
    <span class="meta" id="timeLabel">0.0 / 0.0 s</span>
    <button id="exportBtn" class="primary">导出 WebM</button>
  </div>
  ${audioFile ? `<audio id="bgm" src="${audioFile}" preload="auto"></audio>` : ''}
<script>
const CONFIG = ${embeddedConfig};
const W = 1920, H = 1080;
const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const playBtn = document.getElementById('playBtn');
const restartBtn = document.getElementById('restartBtn');
const scrub = document.getElementById('scrub');
const timeLabel = document.getElementById('timeLabel');
const exportBtn = document.getElementById('exportBtn');
const bgm = document.getElementById('bgm');

const timeline = [];
let totalSec = 0;
for (const s of CONFIG.scenes) {
  timeline.push({ ...s, start: totalSec, end: totalSec + s.durationSec });
  totalSec += s.durationSec;
}
const drops = (CONFIG.audio && CONFIG.audio.dropTimesSec) || [];

const images = {};
window.__promoReady = false;
window.__promoTotalSec = totalSec;

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOut(t) { return t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2; }

function drawCarbeneLogo(cx, cy, size, dark = false) {
  const s = size / 100;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.fillStyle = dark ? '#000000' : '#FFFFFF';
  ctx.fillRect(0, 0, 100, 100);
  ctx.strokeStyle = dark ? '#2A2A28' : '#181715';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(1.25, 1.25, 97.5, 97.5);
  ctx.fillStyle = '#FF0000';
  ctx.beginPath(); ctx.arc(37.5, 32, 7.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(62.5, 32, 7.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = dark ? '#FFFFFF' : '#000000';
  ctx.lineWidth = 9;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(16.5, 67);
  ctx.lineTo(50, 52.5);
  ctx.lineTo(83.5, 67);
  ctx.stroke();
  ctx.restore();
}

function drawScene(scene, localT, alpha, globalT) {
  const p = Math.max(0, Math.min(1, localT / scene.durationSec));
  const e = easeInOut(p);
  ctx.save();
  ctx.globalAlpha = alpha;

  if (scene.captureAction?.type === 'closing_card') {
    const hitTime = drops.length >= 4 ? drops[3] : scene.start + 3.4;
    const hitDelta = globalT - hitTime;
    const pulse = hitDelta >= 0 && hitDelta < 0.7 ? Math.exp(-hitDelta * 6) * 0.045 : 0;

    ctx.fillStyle = '#FAF9F6';
    ctx.fillRect(0, 0, W, H);
    // Subtle Bauhaus grid
    ctx.strokeStyle = '#EAE6DC';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // Side Bauhaus pillars
    ctx.fillStyle = '#C8231B';
    ctx.fillRect(0, 0, 28, H);
    ctx.fillStyle = '#1446A0';
    ctx.fillRect(W - 28, 0, 28, H);

    const enter = easeOutCubic(Math.min(1, localT / 0.7));
    const scale = 0.96 + 0.04 * enter + pulse;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(scale, scale);

    drawCarbeneLogo(0, -185, 168, false);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#181715';
    ctx.font = '800 92px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(CONFIG.brand.name, 0, -20);

    // v1.0.0 badge
    ctx.fillStyle = '#181715';
    ctx.fillRect(198, -86, 134, 46);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 28px "Sarasa UI SC", monospace';
    ctx.fillText(CONFIG.brand.version || 'v1.0.0', 265, -53);

    ctx.fillStyle = '#5A564E';
    ctx.font = '600 34px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(scene.subtitleZh, 0, 44);

    // Platform strip
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-520, 88, 1040, 56);
    ctx.strokeStyle = '#181715';
    ctx.lineWidth = 2;
    ctx.strokeRect(-520, 88, 1040, 56);
    ctx.fillStyle = '#181715';
    ctx.font = '600 24px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(CONFIG.brand.platforms || 'Windows · macOS · Linux · Android · Web Demo', 0, 125);

    ctx.fillStyle = '#1446A0';
    ctx.font = '700 32px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText((CONFIG.brand.webUrl || 'carbene.pages.dev') + '   ·   ' + CONFIG.brand.url, 0, 208);

    ctx.restore();
    ctx.restore();
    return;
  }

  ctx.fillStyle = scene.id === '02_dark_theme_drop' ? '#0E1117' : '#FAF9F6';
  ctx.fillRect(0, 0, W, H);
  const img = images[scene.id];
  if (img) {
    const kb = scene.kenBurns || { startScale: 1, endScale: 1.05, startX: 0, endX: 0, startY: 0, endY: 0 };
    const sc = kb.startScale + (kb.endScale - kb.startScale) * e;
    const ox = kb.startX + (kb.endX - kb.startX) * e;
    const oy = kb.startY + (kb.endY - kb.startY) * e;
    const dw = W * sc, dh = H * sc;
    ctx.drawImage(img, (W - dw) / 2 + ox, (H - dh) / 2 + oy, dw, dh);
  }

  // Opening title chip on first 3.5s
  if (scene.id === '01_workbench_light' && localT < 6.8) {
    const chipA = localT < 0.5 ? easeOutCubic(localT / 0.5) : localT > 6.1 ? Math.max(0, (6.8 - localT) / 0.7) : 1;
    ctx.save();
    ctx.globalAlpha = alpha * chipA;
    drawCarbeneLogo(116, 134, 84, false);
    ctx.fillStyle = 'rgba(24, 23, 21, 0.92)';
    ctx.fillRect(172, 92, 412, 84);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.font = '800 38px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('Carbene v1.0.0', 194, 136);
    ctx.fillStyle = '#DEDAD0';
    ctx.font = '500 18px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('开源 · 本地优先 · 化学工作台', 194, 162);
    ctx.restore();
  }

  // Bauhaus lower-third bar
  const slideIn = easeOutCubic(Math.min(1, localT / 0.42));
  const slideOut = scene.durationSec - localT < 0.25 ? Math.max(0, (scene.durationSec - localT) / 0.25) : 1;
  const vis = Math.min(slideIn, slideOut);
  const barY = H - 180 + (1 - vis) * 185;
  ctx.fillStyle = 'rgba(24, 23, 21, 0.93)';
  ctx.fillRect(60, barY, 1140, 132);
  ctx.fillStyle = scene.accentToken || '#C8231B';
  ctx.fillRect(60, barY, 14, 132);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 42px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.titleZh, 98, barY + 56);

  ctx.fillStyle = '#DEDAD0';
  ctx.font = '500 24px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.subtitleZh, 98, barY + 100);

  // Subtle scene tag top-right
  ctx.fillStyle = scene.accentToken || '#C8231B';
  ctx.fillRect(0, 0, W * Math.min(1, globalT / totalSec), 7);
  ctx.restore();
}

function renderAt(tSec) {
  const globalT = Math.max(0, Math.min(totalSec, tSec));
  ctx.clearRect(0, 0, W, H);
  const tr = CONFIG.transitionSec || 0.45;
  let idx = timeline.findIndex((s) => globalT >= s.start && globalT < s.end);
  if (idx === -1) idx = timeline.length - 1;
  const scene = timeline[idx];
  const localT = globalT - scene.start;

  if (idx > 0 && localT < tr) {
    const prev = timeline[idx - 1];
    drawScene(prev, prev.durationSec, 1, globalT);
    drawScene(scene, localT, easeInOut(localT / tr), globalT);
  } else {
    drawScene(scene, localT, 1, globalT);
  }

  // Subtle Bauhaus accent flash on major drops
  for (const dt of drops.slice(0, 3)) {
    const d = globalT - dt;
    if (d >= 0 && d < 0.28) {
      const f = (1 - d / 0.28) * 0.22;
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, ' + f.toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  // Clean fade-out on final 1.2s
  if (totalSec - globalT < 1.2) {
    const a = 1 - Math.max(0, (totalSec - globalT) / 1.2);
    ctx.save();
    ctx.fillStyle = 'rgba(17, 17, 17, ' + a.toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  scrub.value = String(Math.round((globalT / totalSec) * 1000));
  timeLabel.textContent = globalT.toFixed(1) + ' / ' + totalSec.toFixed(1) + ' s';
}

window.__promoRenderAt = renderAt;

let curTime = 0;
let playing = false;
let lastTs = performance.now();

Promise.all([
  document.fonts.ready,
  ...CONFIG.scenes.map((s) => new Promise((res) => {
    if (s.captureAction?.type === 'closing_card') { res(); return; }
    const img = new Image();
    img.onload = () => { images[s.id] = img; res(); };
    img.onerror = () => { res(); };
    img.src = './frames/' + s.id + '.png';
  })),
]).then(() => {
  renderAt(0);
  window.__promoReady = true;
  const tick = (now) => {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    if (playing) {
      curTime = bgm && !bgm.paused ? bgm.currentTime : curTime + dt;
      if (curTime >= totalSec) {
        curTime = 0;
        if (bgm) { bgm.currentTime = 0; bgm.play().catch(() => {}); }
      }
      renderAt(curTime);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

playBtn.onclick = () => {
  playing = !playing;
  playBtn.textContent = playing ? '暂停' : '播放';
  if (bgm) {
    if (playing) { bgm.currentTime = curTime; bgm.play().catch(() => {}); }
    else bgm.pause();
  }
};
restartBtn.onclick = () => {
  curTime = 0;
  playing = true;
  playBtn.textContent = '暂停';
  if (bgm) { bgm.currentTime = 0; bgm.play().catch(() => {}); }
  renderAt(0);
};
scrub.oninput = () => {
  curTime = (Number(scrub.value) / 1000) * totalSec;
  if (bgm) bgm.currentTime = curTime;
  renderAt(curTime);
};
exportBtn.onclick = () => {
  alert('请运行 node scripts/promo_video/render_promo.mjs 以导出带音轨的 1080p H.264 MP4。');
};
</script>
</body>
</html>
`;
}

async function captureScenes(edgeBin) {
  const { server, port } = await startStaticServer(distDir);
  const debugPort = 9260 + Math.floor(Math.random() * 400);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-promo-cap-'));
  console.log(`Capturing ${scenesConfig.scenes.length} scenes from dist/ (http://127.0.0.1:${port})...`);

  const edgeProc = spawn(edgeBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    '--window-size=1920,1080',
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
      width: 1920,
      height: 1080,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(3400);

    for (const scene of scenesConfig.scenes) {
      if (scene.captureAction?.type === 'closing_card') {
        console.log(`  [skip screenshot] ${scene.id} (vector canvas closing card)`);
        continue;
      }
      await runSceneAction(cdp, scene.captureAction || { type: 'workbench_light' });
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const buf = Buffer.from(shot.data, 'base64');
      const outPath = path.join(framesDir, `${scene.id}.png`);
      fs.writeFileSync(outPath, buf);
      console.log(`  [captured] ${path.relative(repoRoot, outPath)} (${Math.round(buf.length / 1024)} KB)`);
    }
  } finally {
    if (cdp) cdp.close();
    edgeProc.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

async function encodeMp4FromCanvas(edgeBin, ffmpegBin) {
  const fps = scenesConfig.fps || 30;
  const totalSec = scenesConfig.scenes.reduce((acc, s) => acc + s.durationSec, 0);
  const totalFrames = Math.round(totalSec * fps);
  const bgmFile = scenesConfig.audio?.file ? path.join(outDir, scenesConfig.audio.file) : null;
  const hasBgm = bgmFile && fs.existsSync(bgmFile);
  const mp4Path = path.join(outDir, 'carbene_promo_1080p.mp4');

  const { server, port } = await startStaticServer(outDir, { '/fonts/': fontsDir });
  const debugPort = 9360 + Math.floor(Math.random() * 400);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-promo-enc-'));

  console.log(`Rendering ${totalFrames} frames (${totalSec.toFixed(2)}s @ ${fps}fps) via ${ffmpegBin}...`);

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

  const ffArgs = [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-framerate', String(fps),
    '-i', '-',
  ];
  if (hasBgm) {
    ffArgs.push('-i', bgmFile);
  }
  ffArgs.push(
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
  );
  if (hasBgm) {
    ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
  }
  ffArgs.push('-movflags', '+faststart', mp4Path);

  const ffProc = spawn(ffmpegBin, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffStderr = '';
  ffProc.stderr.on('data', (chunk) => {
    ffStderr = (ffStderr + chunk.toString()).slice(-3000);
  });

  let cdp;
  try {
    const page = await waitForDebugEndpoint(debugPort);
    cdp = new CdpClient(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Runtime.enable');

    for (let i = 0; i < 80; i++) {
      const ready = await cdp.evalVal(`Boolean(window.__promoReady)`);
      if (ready) break;
      await sleep(150);
    }

    const startTs = Date.now();
    for (let f = 0; f < totalFrames; f++) {
      const t = f / fps;
      const dataUrl = await cdp.evalVal(
        `(() => { window.__promoRenderAt(${t.toFixed(4)}); return document.getElementById('stage').toDataURL('image/jpeg', 0.94); })()`
      );
      const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const buf = Buffer.from(b64, 'base64');
      if (!ffProc.stdin.write(buf)) {
        await once(ffProc.stdin, 'drain');
      }
      if ((f + 1) % 300 === 0 || f + 1 === totalFrames) {
        const pct = (((f + 1) / totalFrames) * 100).toFixed(0);
        const elapsed = ((Date.now() - startTs) / 1000).toFixed(1);
        console.log(`  [frame ${f + 1}/${totalFrames}] ${pct}% (${elapsed}s)`);
      }
    }
    ffProc.stdin.end();
    const [code] = await once(ffProc, 'close');
    if (code !== 0) {
      throw new Error(`ffmpeg exited with code ${code}: ${ffStderr}`);
    }
  } finally {
    if (cdp) cdp.close();
    edgeProc.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  const stat = fs.statSync(mp4Path);
  console.log(`Encoded MP4: ${path.relative(repoRoot, mp4Path)} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
}

async function main() {
  const edgeBin = findEdgeBinary();
  if (!edgeBin) {
    console.error('ERROR: Microsoft Edge / Chrome binary not found.');
    process.exit(1);
  }
  if (!skipCapture) {
    await captureScenes(edgeBin);
  }
  const playerPath = path.join(outDir, 'promo_player.html');
  fs.writeFileSync(playerPath, buildPromoPlayerHtml(scenesConfig), 'utf8');
  console.log(`Generated standalone player: ${path.relative(repoRoot, playerPath)}`);

  const ffmpegBin = findFfmpegBinary();
  if (ffmpegBin) {
    await encodeMp4FromCanvas(edgeBin, ffmpegBin);
  } else {
    console.log('INFO: ffmpeg not found. Open docs/promo/promo_player.html in Edge/Chrome.');
  }
}

main().catch((err) => {
  console.error('PROMO RENDER FAILED:', err);
  process.exit(1);
});
