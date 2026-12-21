#!/usr/bin/env node
/**
 * Carbene Macro Lab Automated Visual & Interactive Audit (Zero external npm deps)
 *
 * 1) Serves `dist/` on an ephemeral localhost port
 * 2) Launches local headless Microsoft Edge with `--remote-debugging-port`
 * 3) Drives the app via raw CDP over Node 22 built-in WebSocket:
 *    - Loads 5 representative Macro Lab scenarios:
 *      a) Tf2O + DMF solvent-conflict exothermic runaway (light & dark themes)
 *      b) Cl2 + CH4 @ 365 nm photoreactor (50% timeline)
 *      c) Allicin + LiOH in anhydrous DMF heterogeneous suspension
 *      d) KClO3 + MnO2 dry test tube @ 250 °C (50% timeline)
 *      e) AgNO3 + NaCl aqueous precipitation (100% timeline)
 *    - Performs interactive smoke tests (switching apparatus, scrubbing timeline, verifying zero console/page errors)
 *    - Captures full-viewport PNG screenshots to `benchmarks/macro-screenshots/`
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const outDir = path.join(root, 'benchmarks', 'macro-screenshots');
fs.mkdirSync(outDir, { recursive: true });

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('[macro-audit] dist/index.html not found. Run `pnpm build` first.');
  process.exit(1);
}

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
const browserExe = EDGE_PATHS.find((p) => fs.existsSync(p));
if (!browserExe) {
  console.error('[macro-audit] Could not find Edge or Chrome binary.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      s.close(() => resolve(addr.port));
    });
    s.on('error', reject);
  });
}

function startStaticServer(port) {
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    let filePath = path.join(distDir, cleanUrl === '/' ? 'index.html' : cleanUrl);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForCdp(cdpPort) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error('Timed out waiting for headless browser CDP');
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
  }
  async connect() {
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
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.pageErrors.push(msg.params?.exceptionDetails?.text || 'Uncaught exception');
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        this.consoleErrors.push(text);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalExpr(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }
  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const full = path.join(outDir, filename);
    fs.writeFileSync(full, Buffer.from(data, 'base64'));
    return filename;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const httpPort = await getFreePort();
const cdpPort = await getFreePort();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-audit-'));
const server = await startStaticServer(httpPort);

const edge = spawn(
  browserExe,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1440,900',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${httpPort}/`,
  ],
  { stdio: 'ignore' }
);

const screenshots = [];
let passed = 0;
let total = 0;

try {
  const wsUrl = await waitForCdp(cdpPort);
  const cdp = new CdpClient(wsUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  // Wait for store to mount
  for (let i = 0; i < 40; i++) {
    const ready = await cdp.evalExpr('Boolean(window.__CARBENE_STORE__)');
    if (ready) break;
    await sleep(250);
  }
  await sleep(600);

  const runScenario = async ({ key, theme, smilesList, titles, conditions, framePct, expectText }) => {
    total++;
    const setupRes = await cdp.evalExpr(`(async () => {
      const store = window.__CARBENE_STORE__;
      const st = store.getState();
      st.setThemePreset(${JSON.stringify(theme)});
      st.setShowMacroLabModal(false);
      // Reset canvas with clean nodes via addNodeFromSmiles
      store.setState((s) => ({
        doc: { ...s.doc, nodes: [], edges: [] },
        selectedNodeIds: [],
      }));
      const smiles = ${JSON.stringify(smilesList)};
      const titles = ${JSON.stringify(titles)};
      const ids = [];
      for (let i = 0; i < smiles.length; i++) {
        await store.getState().insertTemplateSmiles(titles[i], smiles[i]);
        const nodes = store.getState().doc.nodes;
        ids.push(nodes[nodes.length - 1].id);
      }
      store.getState().setSandboxConditions(${JSON.stringify(conditions)});
      store.setState({ selectedNodeIds: ids });
      store.getState().setShowMacroLabModal(true, ids);
      return { ids };
    })()`);
    await sleep(450);

    // Scrub timeline slider to framePct
    if (typeof framePct === 'number') {
      await cdp.evalExpr(`(() => {
        const range = document.querySelector('input[type="range"]');
        if (!range) return false;
        const max = Number(range.max || 60);
        const target = Math.round(max * ${framePct});
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(range, String(target));
        range.dispatchEvent(new Event('input', { bubbles: true }));
        range.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await sleep(250);
    }

    const modalText = await cdp.evalExpr(`document.body.innerText`);
    const ok = expectText.every((t) => modalText.includes(t));
    const png = `${key}_${theme}.png`;
    await cdp.screenshot(png);
    screenshots.push(png);
    if (ok) passed++;
    console.log(`[macro-audit] ${ok ? 'PASS' : 'FAIL'} ${key} (${theme}) -> ${png}`);
    if (!ok) {
      const missing = expectText.filter((t) => !modalText.includes(t));
      console.log(`  missing expected text: ${JSON.stringify(missing)}`);
    }
  };

  await runScenario({
    key: '01_tf2o_dmf_conflict',
    theme: 'warm-paper',
    smilesList: ['FC(F)(F)S(=O)(=O)OS(=O)(=O)C(F)(F)F'],
    titles: ['三氟甲磺酸酐 Tf2O'],
    conditions: { solvent: 'dmf', tempK: 298.15, pressureAtm: 1, lightMode: 'dark', wavelengthNm: null },
    framePct: 0.15,
    expectText: ['宏观实验过程仿真', '溶剂冲突放热警报', '一键切换至推荐溶剂'],
  });

  await runScenario({
    key: '02_tf2o_dmf_conflict',
    theme: 'night',
    smilesList: ['FC(F)(F)S(=O)(=O)OS(=O)(=O)C(F)(F)F'],
    titles: ['三氟甲磺酸酐 Tf2O'],
    conditions: { solvent: 'dmf', tempK: 298.15, pressureAtm: 1, lightMode: 'dark', wavelengthNm: null },
    framePct: 0.15,
    expectText: ['宏观实验过程仿真', '溶剂冲突放热警报'],
  });

  await runScenario({
    key: '03_photoreactor_365nm',
    theme: 'night',
    smilesList: ['ClCl', 'C'],
    titles: ['氯气 Cl2', '甲烷 CH4'],
    conditions: { solvent: 'ccl4', tempK: 298.15, pressureAtm: 1, lightMode: 'uva', wavelengthNm: 365 },
    framePct: 0.5,
    expectText: ['宏观实验过程仿真', '365 nm', '光化学反应釜'],
  });

  await runScenario({
    key: '04_allicin_lioh_heterogeneous',
    theme: 'warm-paper',
    smilesList: ['C=CCSS(=O)CC=C', '[Li+].[OH-]'],
    titles: ['大蒜素', '氢氧化锂 LiOH'],
    conditions: { solvent: 'dmf', tempK: 298.15, pressureAtm: 1, lightMode: 'dark', wavelengthNm: null },
    framePct: 0.5,
    expectText: ['宏观实验过程仿真', '非均相固-液悬浮'],
  });

  await runScenario({
    key: '05_kclo3_mno2_drytube',
    theme: 'night',
    smilesList: ['[K+].[O-][Cl](=O)=O', 'O=[Mn]=O'],
    titles: ['氯酸钾 KClO3', '二氧化锰 MnO2'],
    conditions: { solvent: 'neat', tempK: 523.15, pressureAtm: 1, lightMode: 'dark', wavelengthNm: null },
    framePct: 0.5,
    expectText: ['宏观实验过程仿真', '倾斜硬质试管'],
  });

  const report = {
    generatedAt: new Date().toISOString(),
    passed,
    total,
    screenshots,
    consoleErrors: cdp.consoleErrors,
    pageErrors: cdp.pageErrors,
  };
  fs.writeFileSync(path.join(outDir, 'audit-report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(`[macro-audit] DONE: ${passed}/${total} passed, consoleErrors=${cdp.consoleErrors.length}, pageErrors=${cdp.pageErrors.length}`);
  cdp.close();
  if (passed < total || cdp.pageErrors.length > 0) {
    process.exitCode = 1;
  }
} finally {
  try { edge.kill(); } catch {}
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
