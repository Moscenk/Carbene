#!/usr/bin/env node
/**
 * Render all diagram/benchmark/outro plates (1920x1080 PNG) + 16:9 and 4:3 covers via Headless Edge CDP.
 * Writes:
 *   <buildDir>/plates/<shot_id>.png
 *   <outputDir>/cover_16x9.png
 *   <outputDir>/cover_4x3.png
 *
 * Usage: node scripts/feature_video/render_plates.mjs [--config project.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

const args = process.argv.slice(2);
const cfgIdx = args.indexOf('--config');
const cfgPath = cfgIdx >= 0 ? path.resolve(args[cfgIdx + 1]) : path.join(HERE, 'project.json');
const proj = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const BUILD_DIR = path.resolve(proj.paths.buildDir);
const OUT_DIR = path.resolve(proj.paths.outputDir);
const FONTS_DIR = path.resolve(REPO, proj.paths.fontsDir);
const POSTER_DIR = path.join(BUILD_DIR, 'montage_posters');
const PLATES_DIR = path.join(BUILD_DIR, 'plates');
const TL_PATH = path.join(BUILD_DIR, 'timeline.json');
fs.mkdirSync(PLATES_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((p) => p && fs.existsSync(p));
if (!EDGE) { console.error('ERROR: Edge not found'); process.exit(1); }
const timeline = JSON.parse(fs.readFileSync(TL_PATH, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const p = decodeURIComponent((req.url || '/').split('?')[0]);
      let fp;
      if (p.startsWith('/fonts/')) fp = path.join(FONTS_DIR, p.slice('/fonts/'.length));
      else if (p.startsWith('/posters/')) fp = path.join(POSTER_DIR, p.slice('/posters/'.length));
      else fp = path.join(HERE, p === '/' ? 'plate.html' : p.replace(/^\/+/, ''));
      if (!fp || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

class Cdp {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 1; this.pending = new Map(); }
  async open() {
    await new Promise((res, rej) => { this.ws.addEventListener('open', res, { once: true }); this.ws.addEventListener('error', rej, { once: true }); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message)); else res(m.result);
      }
    });
  }
  send(method, params = {}) { const id = this.id++; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async evalVal(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r?.result?.value; }
  close() { try { this.ws.close(); } catch {} }
}

async function waitForDebug(port) {
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    try {
      const j = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = j.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page;
    } catch {}
    await sleep(220);
  }
  throw new Error('Edge CDP timeout');
}

async function main() {
  const plateShots = timeline.shots.filter((s) => s.mode === 'plate');
  const posterIds = ['c2s1', 'c3s2', 'c4s1', 'c5s2', 'c6s2', 'c7s1'];
  const posters = posterIds.filter((id) => fs.existsSync(path.join(POSTER_DIR, `${id}.jpg`))).map((id) => `/posters/${id}.jpg`);

  const { server, port } = await startServer();
  const debugPort = 9800 + Math.floor(Math.random() * 180);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-fv-plate-'));
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--force-color-profile=srgb',
    `--user-data-dir=${profileDir}`, `--remote-debugging-port=${debugPort}`,
    '--window-size=1920,1080', 'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  try {
    const page = await waitForDebug(debugPort);
    cdp = new Cdp(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/plate.html` });
    await sleep(700);
    await cdp.evalVal(`window.__plateReady`);

    for (const s of plateShots) {
      await cdp.evalVal(`window.__renderPlate(${JSON.stringify(s.recipe)}, ${JSON.stringify(proj)}, ${JSON.stringify(posters)})`);
      await sleep(120);
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const outPath = path.join(PLATES_DIR, `${s.id}.png`);
      fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
      console.log(`  [plate] ${s.id.padEnd(8)} ${s.recipe} -> ${(fs.statSync(outPath).size / 1024).toFixed(0)} KB`);
    }

    // 16:9 cover
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await cdp.evalVal(`window.__renderCover('16x9', ${JSON.stringify(proj)}, ${JSON.stringify(posters)})`);
    await sleep(200);
    const c16 = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(OUT_DIR, 'cover_16x9.png'), Buffer.from(c16.data, 'base64'));
    console.log('  [cover] cover_16x9.png (1920x1080)');

    // 4:3 cover (1440x1080)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false });
    await cdp.evalVal(`document.documentElement.style.width='1440px'; document.body.style.width='1440px';`);
    await cdp.evalVal(`window.__renderCover('4x3', ${JSON.stringify(proj)}, ${JSON.stringify(posters)})`);
    await sleep(200);
    const c43 = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(OUT_DIR, 'cover_4x3.png'), Buffer.from(c43.data, 'base64'));
    console.log('  [cover] cover_4x3.png (1440x1080)');
  } finally {
    try { cdp?.close(); } catch {}
    try { proc.kill('SIGKILL'); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error('PLATE RENDER FAILED:', e); process.exit(1); });
