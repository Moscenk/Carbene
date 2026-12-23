/**
 * Carbene 架构图 SVG -> PNG 渲染脚本（永久内置 Sarasa Gothic 字体加载校验）
 *
 * 彻底杜绝因直接打开 file:/// SVG 导致的系统回退字体问题：
 *  - 本地 HTTP 同时挂载 /fonts/ (public/fonts/*.woff2)
 *  - 显式声明 @font-face 并等待 document.fonts.load / document.fonts.ready
 *  - 强制断言 Sarasa UI SC (400/600) 与 Sarasa Mono SC (600) 全部就绪，否则非零退出
 *
 * 用法：
 *   pnpm docs:arch
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const fontsDir = path.join(repoRoot, 'public', 'fonts');
const svgPath = path.join(repoRoot, 'docs', 'assets', 'editions-architecture-v100.svg');
const pngPath = path.join(repoRoot, 'docs', 'assets', 'editions-architecture-v100.png');

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const browserBin = findBrowser();
if (!browserBin) {
  console.error('[render-arch] 未找到 Edge / Chrome 可执行文件，请设置 CHROME_PATH 环境变量。');
  process.exit(1);
}

const requiredFonts = [
  'SarasaUiSC-Regular.woff2',
  'SarasaUiSC-SemiBold.woff2',
  'SarasaMonoSC-Regular.woff2',
];
for (const f of requiredFonts) {
  if (!fs.existsSync(path.join(fontsDir, f))) {
    console.error(`[render-arch] 缺少内置字体文件: public/fonts/${f}`);
    process.exit(1);
  }
}

const svg = fs.readFileSync(svgPath, 'utf8');
const vbMatch = svg.match(/viewBox="\s*0\s+0\s+(\d+)\s+(\d+)\s*"/);
const width = vbMatch ? Number(vbMatch[1]) : 1120;
const height = vbMatch ? Number(vbMatch[2]) : 760;

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-Regular.woff2') format('woff2');
    font-weight: 100 500;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-SemiBold.woff2') format('woff2');
    font-weight: 600 900;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: 'Sarasa Mono SC';
    src: url('/fonts/SarasaMonoSC-Regular.woff2') format('woff2');
    font-weight: 100 900;
    font-style: normal;
    font-display: block;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: #FAF9F6; }
  svg { display: block; width: ${width}px; height: ${height}px; }
</style>
</head>
<body>${svg}</body>
</html>`;

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/' || urlPath === '/arch.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  if (urlPath.startsWith('/fonts/')) {
    const file = path.join(fontsDir, path.basename(urlPath));
    if (fs.existsSync(file)) {
      res.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=3600' });
      fs.createReadStream(file).pipe(res);
      return;
    }
  }
  res.writeHead(404);
  res.end('Not found');
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-arch-'));
const debugPort = 9340 + Math.floor(Math.random() * 200);

const proc = spawn(
  browserBin,
  [
    '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `http://127.0.0.1:${port}/`,
  ],
  { stdio: 'ignore' }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
for (let i = 0; i < 60; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    if (r.ok) {
      const list = await r.json();
      page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) break;
    }
  } catch {}
  await sleep(150);
}
if (!page) {
  proc.kill();
  server.close();
  throw new Error('[render-arch] Headless browser CDP endpoint not ready');
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(String(ev.data));
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(m.error.message)) : res(m.result);
  }
});
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = seq++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });

try {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: false,
  });

  const check = await send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      await Promise.all([
        document.fonts.load('400 12px "Sarasa UI SC"'),
        document.fonts.load('600 25px "Sarasa UI SC"'),
        document.fonts.load('600 11px "Sarasa Mono SC"'),
      ]);
      await document.fonts.ready;
      const loaded = Array.from(document.fonts)
        .filter((f) => f.status === 'loaded')
        .map((f) => f.family + ':' + f.weight);
      const okUi400 = document.fonts.check('400 12px "Sarasa UI SC"');
      const okUi600 = document.fonts.check('600 25px "Sarasa UI SC"');
      const okMono = document.fonts.check('600 11px "Sarasa Mono SC"');
      return { loaded, okUi400, okUi600, okMono, allOk: okUi400 && okUi600 && okMono };
    })()`,
  });

  const info = check.result?.value;
  console.log('[render-arch] FONT_CHECK:', JSON.stringify(info));
  console.log('[render-arch] FONTS_LOADED=' + Boolean(info?.allOk));
  if (!info?.allOk) {
    throw new Error('[render-arch] Sarasa Gothic fonts failed to load — aborting PNG export!');
  }

  await sleep(250);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(pngPath, Buffer.from(shot.data, 'base64'));
  console.log(`[render-arch] RENDERED_OK ${pngPath} (${fs.statSync(pngPath).size} bytes, ${width}x${height}@2x)`);
} finally {
  ws.close();
  proc.kill();
  server.close();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {}
}
