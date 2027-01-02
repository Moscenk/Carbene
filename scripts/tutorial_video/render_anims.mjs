#!/usr/bin/env node
/**
 * Render animated clips (hero, 9 chapter bumpers, montage) frame-by-frame via Edge CDP and encode with ffmpeg.
 * Outputs: .tutorial-build/anim_frames/<id>/f_XXXX.jpg and .tutorial-build/anim_clips/<id>.mp4
 * Usage: node render_anims.mjs [--only hero,montage,bumper1] [--encode-only]
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..', '..');
const WORKSPACE = path.resolve(REPO, '..', '..');
const BUILD = path.join(WORKSPACE, '.tutorial-build');
const FRAMES = path.join(BUILD, 'anim_frames');
const CLIPS = path.join(BUILD, 'anim_clips');
const CONTENT = path.join(__dirname, 'content');
const FPS = 24;
const args = process.argv.slice(2);
const encodeOnly = args.includes('--encode-only');
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const only = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim()).filter(Boolean)) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FFMPEG = ['C:\\Program Files (x86)\\FormatFactory\\ffmpeg.exe', 'C:\\ffmpeg\\bin\\ffmpeg.exe'].find((p) => fs.existsSync(p));

function findEdge() {
  return ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        const fp = path.normalize(path.join(WORKSPACE, p));
        if (!fp.startsWith(WORKSPACE) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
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
    this.ws.addEventListener('message', (ev) => { const m = JSON.parse(String(ev.data)); if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); if (m.error) rej(new Error(m.error.message)); else res(m.result); } });
  }
  send(method, params = {}) { const id = this.nextId++; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r && r.result ? r.result.value : undefined; }
  close() { try { this.ws.close(); } catch {} }
}
async function waitForDebug(port, timeoutMs = 30000) { const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { try { const j = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json(); const page = j.find((t) => t.type === 'page'); if (page && page.webSocketDebuggerUrl) return page; } catch {} await sleep(220); } throw new Error('Edge CDP not ready'); }

const chapters = fs.readdirSync(CONTENT).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(CONTENT, f), 'utf8')));
const clips = [];
clips.push({ id: 'hero', kind: 'hero', frames: 4 * FPS });
for (const ch of chapters) {
  if (ch.bumper) clips.push({ id: 'bumper' + ch.chapter, kind: 'bumper', frames: 2 * FPS, payload: { no: ch.bumper.no, zh: ch.title, en: ch.bumper.en, pills: ch.bumper.pills, kick: 'CHAPTER ' + ch.bumper.no + ' · ' + ch.bumper.en } });
}
clips.push({ id: 'montage', kind: 'montage', frames: 14 * FPS });

function encodeClip(c) {
  fs.mkdirSync(CLIPS, { recursive: true });
  const dir = path.join(FRAMES, c.id);
  const out = path.join(CLIPS, c.id + '.mp4');
  if (!FFMPEG) throw new Error('ffmpeg not found');
  const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(FPS), '-start_number', '0', '-i', path.join(dir, 'f_%04d.jpg'), '-frames:v', String(c.frames), '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out];
  const r = spawnSync(FFMPEG, ffArgs, { stdio: 'ignore' });
  if (r.status !== 0) throw new Error('ffmpeg encode failed for ' + c.id + ' status=' + r.status);
  console.log('  [clip] ' + c.id + '.mp4  ' + c.frames + ' frames  ' + (fs.statSync(out).size / 1048576).toFixed(1) + ' MB');
}

async function main() {
  fs.mkdirSync(CLIPS, { recursive: true });
  const todo = clips.filter((c) => !only || only.has(c.id));
  if (encodeOnly) { for (const c of todo) encodeClip(c); return; }
  const edgeBin = findEdge(); if (!edgeBin) throw new Error('Edge not found');
  const { server, port } = await startServer();
  const debugPort = 9850 + Math.floor(Math.random() * 300);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-tut-anim-'));
  const edgeProc = spawn(edgeBin, ['--headless=new', '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--user-data-dir=' + profileDir, '--remote-debugging-port=' + debugPort, '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let cdp;
  try {
    const page = await waitForDebug(debugPort);
    cdp = new Cdp(page.webSocketDebuggerUrl); await cdp.open();
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/project/carbene/scripts/tutorial_video/anim.html' });
    await sleep(1200);
    await cdp.eval('window.__animReady');
    console.log('Rendering ' + todo.length + ' animation clips...');
    for (const c of todo) {
      const dir = path.join(FRAMES, c.id); fs.mkdirSync(dir, { recursive: true });
      const t0 = Date.now();
      for (let i = 0; i < c.frames; i++) {
        const t = i / FPS;
        const payload = JSON.stringify(c.payload || null);
        await cdp.eval('(async()=>{ window.__setAnim(' + JSON.stringify(c.kind) + ',' + payload + ',' + t.toFixed(4) + '); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); return true; })()');
        const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, fromSurface: true });
        fs.writeFileSync(path.join(dir, 'f_' + String(i).padStart(4, '0') + '.jpg'), Buffer.from(shot.data, 'base64'));
        if ((i + 1) % 48 === 0 || i + 1 === c.frames) console.log('  [' + c.id + ' ' + (i + 1) + '/' + c.frames + '] ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
      }
      encodeClip(c);
    }
    console.log('DONE render_anims');
  } finally {
    if (cdp) cdp.close(); try { edgeProc.kill(); } catch {} server.close(); try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}
main().catch((e) => { console.error('RENDER ANIMS FAILED:', e); process.exit(1); });
