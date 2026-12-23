/**
 * Carbene 可复用声明式 1080p 宣传片渲染引擎
 *
 * 特点：
 *  - 零 npm 第三方依赖（基于 Node 22 原生 fetch + WebSocket 驱动 Headless Edge CDP）
 *  - 直接读取 dist/ 与 scripts/promo_video/scenes.json，一键重新抓帧与生成播放器
 *  - 输出：
 *      1) docs/promo/frames/<scene_id>.png (1920×1080 实时应用截图)
 *      2) docs/promo/promo_player.html (独立 60fps Canvas 播放器，支持 Ken Burns、包豪斯转场、时间轴拖动与一键导出 1080p WebM)
 *      3) 若本机安装 ffmpeg，自动合成 docs/promo/carbene_promo_1080p.mp4
 *
 * 用法：node scripts/promo_video/render_promo.mjs
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const distDir = path.join(repoRoot, 'dist');
const outDir = path.join(repoRoot, 'docs', 'promo');
const framesDir = path.join(outDir, 'frames');
const scenesConfig = JSON.parse(fs.readFileSync(path.join(scriptDir, 'scenes.json'), 'utf8'));

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('ERROR: dist/index.html not found. Please run `vite build` first.');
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
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.sqlite': 'application/octet-stream',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      let filePath = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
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
  const clickButtonByText = async (needle) => {
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const btns = Array.from(document.querySelectorAll('button, [role="button"]'));
        const hit = btns.find(b => (b.textContent || '').includes(${JSON.stringify(needle)}) && b.offsetParent !== null);
        if (hit) { hit.click(); return true; }
        return false;
      })()`,
      returnByValue: true,
    });
  };
  const closeModals = async () => {
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      })()`,
    });
    await sleep(250);
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const closeBtn = btns.find(b => (b.getAttribute('title') || '').includes('收起反应详情') && b.offsetParent !== null);
        if (closeBtn) closeBtn.click();
      })()`,
    });
    await sleep(200);
  };

  if (action.type === 'default') {
    await closeModals();
  } else if (action.type === 'open_reaction_detail') {
    await closeModals();
    // 若当前画布为空，先加载旗舰教学示范画布以展示真实方程式与反应详情
    await clickButtonByText('加载 Carbene 旗舰教学关');
    await sleep(900);
    await clickButtonByText('详情');
    await sleep(700);
  } else if (action.type === 'open_atlas') {
    await closeModals();
    await clickButtonByText('机理图谱');
    await sleep(750);
  } else if (action.type === 'open_macro_lab') {
    await closeModals();
    await clickButtonByText('加载 Carbene 旗舰教学关');
    await sleep(800);
    await clickButtonByText('工具');
    await sleep(250);
    await clickButtonByText('宏观实验');
    await sleep(900);
  } else if (action.type === 'open_nuclear_lab') {
    await closeModals();
    await clickButtonByText('工具');
    await sleep(250);
    await clickButtonByText('核化学');
    await sleep(800);
  } else if (action.type === 'open_encyclopedia') {
    await closeModals();
    await clickButtonByText('工具');
    await sleep(250);
    await clickButtonByText('物质百科');
    for (let i = 0; i < 12; i++) {
      await sleep(250);
      const r = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(document.querySelector('svg[aria-label*="2D 结构式"]'))`,
        returnByValue: true,
      });
      if (r?.result?.value) break;
    }
    await sleep(200);
  } else if (action.type === 'open_theme') {
    await closeModals();
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const tBtn = btns.find(b => ((b.getAttribute('title') || '').includes('主题配色') || (b.textContent || '').includes('外观与配色')) && b.offsetParent !== null);
        if (tBtn) tBtn.click();
      })()`,
    });
    await sleep(650);
  } else if (action.type === 'closing_card') {
    await closeModals();
  }
}

function buildPromoPlayerHtml(config) {
  const embeddedConfig = JSON.stringify(config, null, 2);
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${config.title}</title>
<style>
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('../../public/fonts/SarasaUiSC-Regular.woff2') format('woff2');
    font-weight: 400;
  }
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('../../public/fonts/SarasaUiSC-SemiBold.woff2') format('woff2');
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
  button:hover { opacity: 0.9; }
  input[type=range] { flex: 1; accent-color: #C8231B; }
  .meta { font-variant-numeric: tabular-nums; color: #B5B0A6; min-width: 96px; text-align: right; }
</style>
</head>
<body>
  <div class="stage-wrap">
    <canvas id="stage" width="1920" height="1080"></canvas>
  </div>
  <div class="controls">
    <button id="playBtn">暂停</button>
    <button id="restartBtn">重播</button>
    <input id="scrub" type="range" min="0" max="1000" value="0" />
    <span class="meta" id="timeLabel">0.0 / 0.0 s</span>
    <button id="exportBtn" class="primary">导出 1080p WebM</button>
  </div>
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

const timeline = [];
let totalSec = 0;
for (const s of CONFIG.scenes) {
  timeline.push({ ...s, start: totalSec, end: totalSec + s.durationSec });
  totalSec += s.durationSec;
}

const images = {};
Promise.all(CONFIG.scenes.map((s) => new Promise((res) => {
  const img = new Image();
  img.onload = () => { images[s.id] = img; res(); };
  img.onerror = () => { res(); };
  img.src = './frames/' + s.id + '.png';
}))).then(() => {
  startLoop();
});

let curTime = 0;
let playing = true;
let lastTs = performance.now();
let recording = false;

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOut(t) { return t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2; }

function drawScene(scene, localT, alpha) {
  const p = Math.max(0, Math.min(1, localT / scene.durationSec));
  const e = easeInOut(p);
  ctx.save();
  ctx.globalAlpha = alpha;

  if (scene.captureAction?.type === 'closing_card') {
    ctx.fillStyle = '#FAF9F6';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#C8231B';
    ctx.fillRect(0, 0, 26, H);
    ctx.fillStyle = '#1446A0';
    ctx.fillRect(W - 26, 0, 26, H);
    ctx.fillStyle = '#181715';
    ctx.font = '800 96px "Sarasa UI SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(CONFIG.brand.name, W / 2, H / 2 - 48);
    ctx.fillStyle = '#5A564E';
    ctx.font = '600 34px "Sarasa UI SC", sans-serif';
    ctx.fillText(scene.subtitleZh, W / 2, H / 2 + 24);
    ctx.fillStyle = '#1446A0';
    ctx.font = '700 30px "Sarasa UI SC", sans-serif';
    ctx.fillText(CONFIG.brand.url, W / 2, H / 2 + 96);
    ctx.restore();
    return;
  }

  ctx.fillStyle = '#FAF9F6';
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

  // Bauhaus lower-third bar
  const slideIn = easeOutCubic(Math.min(1, localT / 0.55));
  const barY = H - 186 + (1 - slideIn) * 190;
  ctx.fillStyle = 'rgba(24, 23, 21, 0.92)';
  ctx.fillRect(64, barY, 1080, 134);
  ctx.fillStyle = scene.accentToken || '#C8231B';
  ctx.fillRect(64, barY, 12, 134);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 42px "Sarasa UI SC", sans-serif';
  ctx.fillText(scene.titleZh, 100, barY + 58);

  ctx.fillStyle = '#DEDAD0';
  ctx.font = '500 24px "Sarasa UI SC", sans-serif';
  ctx.fillText(scene.subtitleZh, 100, barY + 102);

  // Subtle top progress strip
  ctx.fillStyle = scene.accentToken || '#C8231B';
  ctx.fillRect(0, 0, W * (curTime / totalSec), 6);
  ctx.restore();
}

function renderFrame() {
  ctx.clearRect(0, 0, W, H);
  const tr = CONFIG.transitionSec || 0.6;
  const activeIdx = Math.max(0, timeline.findIndex((s) => curTime >= s.start && curTime < s.end));
  const idx = activeIdx === -1 ? timeline.length - 1 : activeIdx;
  const scene = timeline[idx];
  const localT = curTime - scene.start;

  if (idx > 0 && localT < tr) {
    const prev = timeline[idx - 1];
    drawScene(prev, prev.durationSec, 1);
    drawScene(scene, localT, easeInOut(localT / tr));
  } else {
    drawScene(scene, localT, 1);
  }
  scrub.value = String(Math.round((curTime / totalSec) * 1000));
  timeLabel.textContent = curTime.toFixed(1) + ' / ' + totalSec.toFixed(1) + ' s';
}

function startLoop() {
  const tick = (now) => {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    if (playing) {
      curTime += dt;
      if (curTime >= totalSec) {
        if (recording) {
          curTime = totalSec;
          renderFrame();
          playing = false;
          return;
        }
        curTime = 0;
      }
    }
    renderFrame();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

playBtn.onclick = () => { playing = !playing; playBtn.textContent = playing ? '暂停' : '播放'; };
restartBtn.onclick = () => { curTime = 0; playing = true; playBtn.textContent = '暂停'; };
scrub.oninput = () => { curTime = (Number(scrub.value) / 1000) * totalSec; renderFrame(); };

exportBtn.onclick = async () => {
  if (recording) return;
  recording = true;
  exportBtn.textContent = '录制中…';
  curTime = 0;
  playing = true;
  const stream = canvas.captureStream(CONFIG.fps || 60);
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    const blob = new Blob(chunks, { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'carbene_promo_1080p.webm';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    recording = false;
    exportBtn.textContent = '导出 1080p WebM';
  };
  rec.start();
  const stopCheck = setInterval(() => {
    if (!playing || curTime >= totalSec) {
      clearInterval(stopCheck);
      rec.stop();
    }
  }, 150);
};
</script>
</body>
</html>
`;
}

async function main() {
  const edgeBin = findEdgeBinary();
  if (!edgeBin) {
    console.error('ERROR: Microsoft Edge / Chrome binary not found for headless frame capture.');
    process.exit(1);
  }
  const { server, port } = await startStaticServer();
  const debugPort = 9222 + Math.floor(Math.random() * 600);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-promo-'));
  console.log(`Serving dist/ at http://127.0.0.1:${port} · Launching Edge CDP on :${debugPort}`);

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
    // Wait for fonts & extended KB startup
    await sleep(3200);

    for (const scene of scenesConfig.scenes) {
      if (scene.captureAction?.type === 'closing_card') {
        console.log(`  [skip screenshot] ${scene.id} (vector canvas closing card)`);
        continue;
      }
      await runSceneAction(cdp, scene.captureAction || { type: 'default' });
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const outPath = path.join(framesDir, `${scene.id}.png`);
      fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
      console.log(`  [captured] ${path.relative(repoRoot, outPath)} (${Math.round(Buffer.from(shot.data, 'base64').length / 1024)} KB)`);
    }
  } finally {
    if (cdp) cdp.close();
    edgeProc.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  const playerPath = path.join(outDir, 'promo_player.html');
  fs.writeFileSync(playerPath, buildPromoPlayerHtml(scenesConfig), 'utf8');
  console.log(`Generated standalone 1080p player: ${path.relative(repoRoot, playerPath)}`);

  // Optional auto-MP4 via ffmpeg if installed on PATH
  const ffCheck = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (ffCheck.status === 0) {
    const mp4Path = path.join(outDir, 'carbene_promo_1080p.mp4');
    console.log('ffmpeg detected — encoding MP4...');
    const listFile = path.join(outDir, 'ffconcat.txt');
    const lines = [];
    for (const s of scenesConfig.scenes) {
      const fp = path.join(framesDir, `${s.id}.png`);
      if (fs.existsSync(fp)) {
        lines.push(`file '${fp.replace(/\\/g, '/')}'`);
        lines.push(`duration ${s.durationSec}`);
      }
    }
    if (lines.length >= 2) {
      lines.push(lines[lines.length - 2]);
      fs.writeFileSync(listFile, lines.join('\n'), 'utf8');
      spawnSync('ffmpeg', [
        '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
        '-vf', 'fps=30,format=yuv420p',
        '-c:v', 'libx264', '-crf', '18', mp4Path,
      ], { stdio: 'inherit' });
      console.log(`Encoded MP4: ${path.relative(repoRoot, mp4Path)}`);
    }
  } else {
    console.log('INFO: ffmpeg not installed. Open docs/promo/promo_player.html in Edge/Chrome and click "导出 1080p WebM" to export video.');
  }
}

main().catch((err) => {
  console.error('PROMO RENDER FAILED:', err);
  process.exit(1);
});
