#!/usr/bin/env node
/**
 * Render motion-graphics clips (hero, montage, 9 chapter bumpers) from anim.html via Headless Edge CDP.
 * Writes <buildDir>/anim_clips/<id>.mp4 at exact frame count CFR 24 fps BT.709.
 *
 * Usage: node scripts/feature_video/render_anims.mjs [--config project.json] [--only hero,montage]
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

const args = process.argv.slice(2);
const cfgIdx = args.indexOf('--config');
const cfgPath = cfgIdx >= 0 ? path.resolve(args[cfgIdx + 1]) : path.join(HERE, 'project.json');
const proj = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const onlyIdx = args.indexOf('--only');
const onlySet = onlyIdx >= 0 ? new Set(args[onlyIdx + 1].split(',').map((s) => s.trim()).filter(Boolean)) : null;

const BUILD_DIR = path.resolve(proj.paths.buildDir);
const FONTS_DIR = path.resolve(REPO, proj.paths.fontsDir);
const POSTER_DIR = path.join(BUILD_DIR, 'montage_posters');
const FRAMES_DIR = path.join(BUILD_DIR, 'anim_frames');
const CLIPS_DIR = path.join(BUILD_DIR, 'anim_clips');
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

if (!FFMPEG || !EDGE) { console.error('ERROR: ffmpeg or Edge not found'); process.exit(1); }
const timeline = JSON.parse(fs.readFileSync(TL_PATH, 'utf8'));
fs.mkdirSync(CLIPS_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const p = decodeURIComponent((req.url || '/').split('?')[0]);
      let fp = null;
      if (p.startsWith('/fonts/')) fp = path.join(FONTS_DIR, p.slice('/fonts/'.length));
      else if (p.startsWith('/posters/')) fp = path.join(POSTER_DIR, p.slice('/posters/'.length));
      else fp = path.join(HERE, p === '/' ? 'anim.html' : p.replace(/^\/+/, ''));
      if (!fp || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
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
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  async evalVal(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r?.result?.value;
  }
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
  const animClips = timeline.clips.filter((c) => c.kind === 'anim' && (!onlySet || onlySet.has(c.id)));
  const posterCandidates = ['c2s1', 'c3s2', 'c4s1', 'c5s2', 'c6s2', 'c6s4', 'c7s1', 'c8s2'];
  const posterUrls = posterCandidates.map((id) => `/posters/${id}.jpg`);

  const { server, port } = await startServer();
  const debugPort = 9750 + Math.floor(Math.random() * 200);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-fv-anim-'));
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--force-color-profile=srgb',
    `--user-data-dir=${profileDir}`, `--remote-debugging-port=${debugPort}`,
    `--window-size=${W},${H}`, 'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  try {
    const page = await waitForDebug(debugPort);
    cdp = new Cdp(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/anim.html` });
    await sleep(800);
    await cdp.evalVal(`window.__initAnim(${JSON.stringify({ palette: proj.palette, version: proj.version, posters: posterUrls })})`);

    for (const c of animClips) {
      const fdir = path.join(FRAMES_DIR, c.id);
      fs.rmSync(fdir, { recursive: true, force: true });
      fs.mkdirSync(fdir, { recursive: true });
      const dur = c.frames / FPS;
      const payload = c.bumper ? { no: c.bumper.no, en: c.bumper.en, pills: c.bumper.pills, title: c.title } : {};
      for (let i = 0; i < c.frames; i++) {
        await cdp.evalVal(`window.__renderFrame(${JSON.stringify(c.animKind)}, ${(i / FPS).toFixed(4)}, ${dur.toFixed(4)}, ${JSON.stringify(payload)})`);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, fromSurface: true });
        fs.writeFileSync(path.join(fdir, `f_${String(i).padStart(4, '0')}.jpg`), Buffer.from(shot.data, 'base64'));
      }
      const outPath = path.join(CLIPS_DIR, `${c.id}.mp4`);
      const ffArgs = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-framerate', String(FPS), '-start_number', '0',
        '-i', path.join(fdir, 'f_%04d.jpg'),
        '-frames:v', String(c.frames),
        '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '17',
        '-pix_fmt', 'yuv420p',
        '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-movflags', '+faststart',
        outPath,
      ];
      const r = spawnSync(FFMPEG, ffArgs, { stdio: 'pipe' });
      if (r.status !== 0) throw new Error(`ffmpeg failed for ${c.id}: ${r.stderr.toString('utf8').slice(-600)}`);
      fs.rmSync(fdir, { recursive: true, force: true });
      console.log(`  [anim] ${c.id.padEnd(10)} ${c.frames}f (${dur.toFixed(1)}s) -> ${(fs.statSync(outPath).size / 1048576).toFixed(2)} MB`);
    }
  } finally {
    try { cdp?.close(); } catch {}
    try { proc.kill('SIGKILL'); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error('ANIM RENDER FAILED:', e); process.exit(1); });
