#!/usr/bin/env node
/**
 * Render all tutorial plates (2400x1350 PNG; HTML is 1920x1080 @1.25 DSF) and 16:9 / 4:3 covers via headless Edge CDP.
 * Usage: node render_plates.mjs [--only id1,id2] [--no-covers] [--force]
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO = path.resolve(__dirname, '..', '..');
const WORKSPACE = path.resolve(REPO, '..', '..');
const BUILD = path.join(WORKSPACE, '.tutorial-build');
const PLATES = path.join(BUILD, 'plates');
const COVERS = path.join(BUILD, 'covers');
const CONTENT = path.join(__dirname, 'content');
const args = process.argv.slice(2);
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const only = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim()).filter(Boolean)) : null;
const noCovers = args.includes('--no-covers');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findEdge() {
  const list = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return list.find((p) => fs.existsSync(p));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        let fp = path.normalize(path.join(WORKSPACE, p));
        if (!fp.startsWith(WORKSPACE)) { res.writeHead(403); res.end('forbidden'); return; }
        if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('not found: ' + p); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(fp).pipe(res);
      } catch (e) { res.writeHead(500); res.end(String(e)); }
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

class Cdp {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.nextId = 1; this.pending = new Map(); }
  async open() {
    await new Promise((res, rej) => { this.ws.addEventListener('open', res, { once: true }); this.ws.addEventListener('error', rej, { once: true }); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); if (m.error) rej(new Error(m.error.message)); else res(m.result); }
    });
  }
  send(method, params = {}) { const id = this.nextId++; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'eval error');
    return r && r.result ? r.result.value : undefined;
  }
  close() { try { this.ws.close(); } catch {} }
}

async function waitForDebug(port, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/json/list');
      const j = await r.json();
      const page = j.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) return page;
    } catch {}
    await sleep(220);
  }
  throw new Error('Edge CDP endpoint not ready on ' + port);
}

function buildPlateData(chapters, timeline) {
  const byId = {};
  for (const s of timeline.shots) byId[s.id] = s;
  const shots = {};
  for (const ch of chapters) {
    for (const shot of ch.shots) {
      const t = byId[shot.id];
      if (!t) continue;
      shots[shot.id] = { ...shot, chapter: ch.chapter, startSec: t.startSec, durSec: t.durSec };
    }
  }
  return { fps: timeline.fps, totalSec: timeline.totalSec, chapters: timeline.chapters, shots };
}

async function main() {
  const edgeBin = findEdge();
  if (!edgeBin) throw new Error('Edge/Chrome not found');
  const timeline = JSON.parse(fs.readFileSync(path.join(BUILD, 'timeline.json'), 'utf8'));
  const chapters = fs.readdirSync(CONTENT).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(CONTENT, f), 'utf8')));
  fs.writeFileSync(path.join(BUILD, 'plate_data.json'), JSON.stringify(buildPlateData(chapters, timeline), null, 1), 'utf8');
  fs.mkdirSync(PLATES, { recursive: true });
  fs.mkdirSync(COVERS, { recursive: true });

  const { server, port } = await startServer();
  const debugPort = 9450 + Math.floor(Math.random() * 300);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-tut-plates-'));
  const edgeProc = spawn(edgeBin, [
    '--headless=new', '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--user-data-dir=' + profileDir, '--remote-debugging-port=' + debugPort, '--window-size=1920,1080', 'about:blank'
  ], { stdio: 'ignore' });
  let cdp;
  try {
    const page = await waitForDebug(debugPort);
    cdp = new Cdp(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1.25, mobile: false });
    await cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/project/carbene/scripts/tutorial_video/plate.html' });
    for (let i = 0; i < 100; i++) {
      try { if (await cdp.eval('Boolean(window.__ready)')) break; } catch {}
      await sleep(150);
    }
    await cdp.eval('window.__ready');
    const err = await cdp.eval('window.__loadError || ""');
    if (err) throw new Error('plate load error: ' + err);

    const shotIds = timeline.shots.map((s) => s.id).filter((id) => !only || only.has(id));
    console.log('Rendering ' + shotIds.length + ' plates...');
    let n = 0;
    for (const id of shotIds) {
      const out = path.join(PLATES, id + '.png');
      if (!only && fs.existsSync(out) && fs.statSync(out).size > 10000 && args.includes('--resume')) { n++; continue; }
      await cdp.eval('window.__showShot(' + JSON.stringify(id) + ')');
      await sleep(40);
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
      fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
      n++;
      if (n % 5 === 0 || n === shotIds.length) console.log('  [plate ' + n + '/' + shotIds.length + '] ' + id);
    }

    if (!noCovers) {
      console.log('Rendering covers...');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1.0, mobile: false });
      await cdp.eval('window.__renderCover("16x9")');
      await sleep(120);
      let shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      fs.writeFileSync(path.join(COVERS, 'cover_16x9.png'), Buffer.from(shot.data, 'base64'));
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1.0, mobile: false });
      await cdp.eval('window.__renderCover("4x3")');
      await sleep(120);
      shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      fs.writeFileSync(path.join(COVERS, 'cover_4x3.png'), Buffer.from(shot.data, 'base64'));
      console.log('  covers written.');
    }
    console.log('DONE render_plates');
  } finally {
    if (cdp) cdp.close();
    try { edgeProc.kill(); } catch {}
    server.close();
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error('RENDER PLATES FAILED:', e); process.exit(1); });
