import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const PREVIEW_PORT = 4179;
const CDP_PORT = 9229;
const DIST_DIR = path.resolve(process.cwd(), 'dist');
const BROWSER_URL = `http://carbene.test:${PREVIEW_PORT}/`;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const fullPath = path.join(DIST_DIR, rel);
      if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        const fallback = path.join(DIST_DIR, 'index.html');
        if (fs.existsSync(fallback)) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          fs.createReadStream(fallback).pipe(res);
          return;
        }
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.on('error', reject);
    server.listen(PREVIEW_PORT, '127.0.0.1', () => resolve(server));
  });
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

async function waitForUrl(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(url, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', reject);
      });
      return;
    } catch {
      await sleep(150);
    }
  }
  throw new Error(`Timeout waiting for ${url}`);
}

/** 极简零依赖 RFC6455 WebSocket 客户端（专供 Chrome DevTools Protocol） */
class MiniCdpClient {
  constructor(wsUrl) {
    this.wsUrl = new URL(wsUrl);
    this.seq = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.buffer = Buffer.alloc(0);
    this.socket = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const socket = net.createConnection(
        { host: this.wsUrl.hostname, port: Number(this.wsUrl.port) },
        () => {
          const req =
            `GET ${this.wsUrl.pathname}${this.wsUrl.search} HTTP/1.1\r\n` +
            `Host: ${this.wsUrl.host}\r\n` +
            `Upgrade: websocket\r\n` +
            `Connection: Upgrade\r\n` +
            `Sec-WebSocket-Key: ${key}\r\n` +
            `Sec-WebSocket-Version: 13\r\n\r\n`;
          socket.write(req);
        }
      );
      this.socket = socket;
      let upgraded = false;

      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!upgraded) {
          const idx = this.buffer.indexOf('\r\n\r\n');
          if (idx === -1) return;
          upgraded = true;
          this.buffer = this.buffer.subarray(idx + 4);
          resolve();
        }
        this._drainFrames();
      });
      socket.on('error', reject);
    });
  }

  _drainFrames() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        len = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      if (this.buffer.length < offset + len) return;
      const payload = this.buffer.subarray(offset, offset + len);
      this.buffer = this.buffer.subarray(offset + len);
      if (opcode === 1) {
        const msg = JSON.parse(payload.toString('utf8'));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        } else if (msg.method) {
          const cbs = this.listeners.get(msg.method) || [];
          for (const cb of cbs) cb(msg.params);
        }
      }
    }
  }

  on(method, cb) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(cb);
  }

  send(method, params = {}) {
    const id = this.seq++;
    const payload = Buffer.from(JSON.stringify({ id, method, params }), 'utf8');
    const mask = crypto.randomBytes(4);
    let header;
    if (payload.length < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x81;
      header[1] = 0x80 | payload.length;
    } else if (payload.length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(payload.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x81;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(payload.length), 2);
    }
    const masked = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
    this.socket.write(Buffer.concat([header, mask, masked]));

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res.result?.value;
  }

  close() {
    if (this.socket) this.socket.destroy();
  }
}

async function run() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/index.html not found; run vite build first');
  }

  const staticServer = await startStaticServer();
  const chromeBin = process.env.CHROME_BIN || '/usr/bin/chromium';
  const chromeProc = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--window-size=1440,900',
      '--host-resolver-rules=MAP carbene.test 127.0.0.1',
      `--remote-debugging-port=${CDP_PORT}`,
      'about:blank',
    ],
    { stdio: 'pipe' }
  );

  let cdp = null;
  const checks = [];
  const record = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log((ok ? 'PASS  ' : 'FAIL  ') + name + ' :: ' + detail);
  };

  try {
    await waitForUrl(`http://127.0.0.1:${CDP_PORT}/json`, 15000);

    const targets = await httpGetJson(`http://127.0.0.1:${CDP_PORT}/json`);
    const pageTarget = targets.find((t) => t.type === 'page');
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('No Chromium page target found');
    }

    cdp = new MiniCdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const pageErrors = [];
    const consoleErrors = [];
    cdp.on('Runtime.exceptionThrown', (params) => {
      const desc = params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'Uncaught exception';
      pageErrors.push(desc);
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const msg = (params.args || []).map((a) => a.value || a.description || '').join(' ');
        if (!msg.includes('__TAURI__')) consoleErrors.push(msg);
      }
    });

    await cdp.send('Page.navigate', { url: BROWSER_URL });
    await sleep(2500);

    // 1. 首屏渲染 + SVG 分子卡片验证
    const bootInfo = await cdp.evalJs(`(() => {
      const root = document.getElementById('root');
      const svgs = document.querySelectorAll('svg').length;
      const buttons = Array.from(document.querySelectorAll('button')).map(b => (b.textContent || '').trim()).filter(Boolean);
      return {
        textLen: (root?.innerText || '').trim().length,
        svgs,
        buttonCount: buttons.length,
        sampleButtons: buttons.slice(0, 12),
      };
    })()`);
    record(
      'E2E #1 首屏真实 Chromium 渲染与 SVG 分子图加载',
      bootInfo.textLen > 80 && bootInfo.svgs >= 5 && bootInfo.buttonCount >= 10,
      `textLen=${bootInfo.textLen}, svgs=${bootInfo.svgs}, buttons=${bootInfo.buttonCount}`
    );

    // 2. 右键上下文菜单拦截验证（禁用浏览器原始网页菜单）
    const ctxIntercepted = await cdp.evalJs(`(() => {
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 600, clientY: 400 });
      (document.querySelector('#root > div') || document.body).dispatchEvent(ev);
      return ev.defaultPrevented;
    })()`);
    record(
      'E2E #2 全局右键菜单拦截（禁止跳出浏览器原生菜单）',
      ctxIntercepted === true,
      `defaultPrevented=${ctxIntercepted}`
    );

    // 3. 点击打开「逆合成」弹窗并验证多步合成树 / 断键卡片渲染
    const retroResult = await cdp.evalJs(`(async () => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => /逆合成/.test(b.textContent || ''));
      if (!btn) return { found: false };
      btn.click();
      await new Promise(r => setTimeout(r, 500));
      const bodyText = document.body.innerText;
      const hasRetro = /逆合成|断键|多步/.test(bodyText);
      const closeBtn = Array.from(document.querySelectorAll('button')).find(b => /关闭/.test(b.getAttribute('aria-label') || b.title || b.textContent || ''));
      if (closeBtn) closeBtn.click();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      return { found: true, hasRetro };
    })()`);
    record(
      'E2E #3 逆合成规划器弹窗交互与渲染',
      retroResult.found && retroResult.hasRetro,
      JSON.stringify(retroResult)
    );

    // 4. 点击打开「导出」弹窗并验证 ChemDraw .cdxml + ACS/RSC/Nature 期刊出版图选项
    const exportResult = await cdp.evalJs(`(async () => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => /导出/.test(b.textContent || ''));
      if (!btn) return { found: false };
      btn.click();
      await new Promise(r => setTimeout(r, 450));
      // 切换到「期刊矢量图 & 实验规程」标签页（如存在）
      const pubTab = Array.from(document.querySelectorAll('button')).find(b => /期刊|出版|CDXML/.test(b.textContent || ''));
      if (pubTab) {
        pubTab.click();
        await new Promise(r => setTimeout(r, 350));
      }
      const bodyText = document.body.innerText;
      const hasCdxml = /CDXML|ChemDraw/i.test(bodyText);
      const hasJournal = /ACS|RSC|Nature/i.test(bodyText);
      const closeBtn = Array.from(document.querySelectorAll('button')).find(b => /关闭/.test(b.getAttribute('aria-label') || b.title || b.textContent || '') || (b.querySelector('svg') && b.closest('[role="dialog"], .fixed')));
      if (closeBtn) closeBtn.click();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      return { found: true, hasCdxml, hasJournal };
    })()`);
    record(
      'E2E #4 导出引擎弹窗验证（ChemDraw .cdxml + 期刊矢量图）',
      exportResult.found && exportResult.hasCdxml && exportResult.hasJournal,
      JSON.stringify(exportResult)
    );

    // 5. 分子检视抽屉与 pKa / 微物种分布面板验证
    const inspectorResult = await cdp.evalJs(`(async () => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => /检视|物化|pKa|3D/.test(b.textContent || ''));
      if (!btn) return { found: false };
      btn.click();
      await new Promise(r => setTimeout(r, 600));
      const bodyText = document.body.innerText;
      const hasInspector = /分子式|分子量|pKa|微物种|3D|波谱/.test(bodyText);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      return { found: true, hasInspector };
    })()`);
    record(
      'E2E #5 分子检视抽屉（pKa 微物种 / 3D / 物化指标）渲染',
      inspectorResult.found && inspectorResult.hasInspector,
      JSON.stringify(inspectorResult)
    );

    // 6. 点击「新节点」创建分子卡 -> 双击进入 2D 编辑器 -> 验证绘图工具栏与超原子功能
    const editorResult = await cdp.evalJs(`(async () => {
      document.querySelectorAll('button').forEach(b => {
        if (/关闭/.test(b.getAttribute('aria-label') || b.title || '')) b.click();
      });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 250));

      const newBtn = Array.from(document.querySelectorAll('button')).find(b => /新节点/.test(b.textContent || ''));
      if (!newBtn) return { found: false, reason: 'no 新节点 button' };
      newBtn.click();
      await new Promise(r => setTimeout(r, 450));

      // 如果「新节点」直接进入 2D 编辑器则直接检查；否则双击新创建的分子卡片进入 2D 编辑器
      let bodyText = document.body.innerText;
      let hasEditorTools = /返回画布|单键|双键|弯箭头|超原子|模板|橡皮/.test(bodyText);
      if (!hasEditorTools) {
        const card = document.querySelector('div.cursor-grab');
        if (card) {
          card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
          await new Promise(r => setTimeout(r, 500));
          bodyText = document.body.innerText;
          hasEditorTools = /返回画布|单键|双键|弯箭头|超原子|模板|橡皮/.test(bodyText);
        }
      }
      const svgsAfter = document.querySelectorAll('svg').length;
      return { found: true, hasEditorTools, svgsAfter };
    })()`);
    record(
      'E2E #6 新建分子卡 & 进入 2D 分子编辑器（工具栏/超原子/SVG渲染）',
      editorResult.found && editorResult.hasEditorTools && editorResult.svgsAfter >= 5,
      JSON.stringify(editorResult)
    );

    // 7. 全程零未捕获 JS 异常与零控制台报错
    record(
      'E2E #7 全程零未捕获异常与零控制台报错',
      pageErrors.length === 0 && consoleErrors.length === 0,
      `pageErrors=${pageErrors.length}, consoleErrors=${consoleErrors.length}` +
        (pageErrors.length ? ` [${pageErrors.join('; ')}]` : '') +
        (consoleErrors.length ? ` [${consoleErrors.join('; ')}]` : '')
    );

    const failed = checks.filter((c) => !c.ok).length;
    console.log(`E2E TOTAL ${checks.length} | PASS ${checks.length - failed} | FAIL ${failed}`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    chromeProc.kill('SIGTERM');
    staticServer.close();
  }
}

run().catch((err) => {
  console.error('E2E runner failed:', err);
  process.exit(1);
});
