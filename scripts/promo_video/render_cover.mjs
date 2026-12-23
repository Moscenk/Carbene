/**
 * Carbene v1.0.0 B 站高点击率 1080p 封面生成器（含功能概述 + 真实实机画面）
 *
 * 特点：
 *  - 零第三方依赖（Node 22 原生 http + fetch + WebSocket 驱动 Headless Edge CDP）
 *  - 复用本地 Sarasa UI SC 字体与 docs/promo/clips/ 下真实录屏帧
 *  - 精确单连续折线 :CH2 Logo（零顶角凸起）
 *  - 严格避让 B 站右下角时长角标遮挡区（x > 1680, y > 965 留空）
 *
 * 输出：
 *  - docs/promo/carbene_cover_1080p.png（gitignored）
 *  - 同步复制一份至 D:\Carbene\Carbene-v1.0.0-cover-1080p.png
 *
 * 用法：
 *   node scripts/promo_video/render_cover.mjs
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const fontsDir = path.join(repoRoot, 'public', 'fonts');
const clipsDir = path.join(repoRoot, 'docs', 'promo', 'clips');
const out16x9Path = path.join(repoRoot, 'docs', 'promo', 'carbene_cover_16x9.png');
const copy16x9Dest = 'D:\\Carbene\\Carbene-v1.0.0-cover-16x9.png';
const out4x3Path = path.join(repoRoot, 'docs', 'promo', 'carbene_cover_4x3.png');
const copy4x3Dest = 'D:\\Carbene\\Carbene-v1.0.0-cover-4x3.png';
const legacyCopyDest = 'D:\\Carbene\\Carbene-v1.0.0-cover-1080p.png';

function pickClipFrameDataUrl(clipId, preferredIdx) {
  const clipDir = path.join(clipsDir, clipId);
  const manifestPath = path.join(clipDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing clip manifest: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const idx = Math.max(0, Math.min(preferredIdx, manifest.frameFiles.length - 1));
  const file = manifest.frameFiles[idx];
  const fullPath = path.join(clipDir, file);
  const b64 = fs.readFileSync(fullPath).toString('base64');
  console.log(`  [frame] ${clipId} idx=${idx}/${manifest.frameFiles.length} (${file})`);
  return `data:image/jpeg;base64,${b64}`;
}

function findEdgeBinary() {
  const list = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ];
  return list.find((p) => fs.existsSync(p)) || null;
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
    await sleep(180);
  }
  throw new Error('Timed out waiting for Headless Edge CDP');
}

function buildCoverHtml({ heroSrc, macroSrc, periodicSrc }) {
  // Source clip resolution is 1760 × 920
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-Regular.woff2') format('woff2');
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-SemiBold.woff2') format('woff2');
    font-weight: 600 800;
    font-style: normal;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1920px;
    height: 1080px;
    overflow: hidden;
    background: #0B0F17;
    color: #F8FAFC;
    font-family: 'Sarasa UI SC', 'Microsoft YaHei', sans-serif;
  }

  .canvas {
    position: relative;
    width: 1920px;
    height: 1080px;
    background:
      radial-gradient(ellipse 760px 620px at 14% 26%, rgba(200, 35, 27, 0.24) 0%, rgba(200, 35, 27, 0) 68%),
      radial-gradient(ellipse 840px 700px at 84% 72%, rgba(20, 70, 160, 0.30) 0%, rgba(20, 70, 160, 0) 70%),
      radial-gradient(ellipse 520px 400px at 56% 12%, rgba(245, 158, 11, 0.10) 0%, rgba(245, 158, 11, 0) 72%),
      #0B0F17;
  }

  /* Subtle precision dot/line grid */
  .grid-overlay {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(255,255,255,0.036) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.036) 1px, transparent 1px);
    background-size: 48px 48px;
    mask-image: radial-gradient(ellipse 92% 90% at 50% 50%, black 40%, transparent 100%);
    pointer-events: none;
  }

  /* Thin top structural accent bar */
  .top-stripe {
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 6px;
    background: linear-gradient(90deg, #C8231B 0%, #F59E0B 34%, #1446A0 72%, #0891B2 100%);
  }

  /* Subtle side bar accent */
  .left-bar {
    position: absolute;
    left: 0; top: 6px; bottom: 0;
    width: 10px;
    background: linear-gradient(180deg, #C8231B 0%, #7F1D1D 52%, #1446A0 100%);
  }

  /* ---- LEFT COLUMN (x: 68..815) ---- */
  .left-col {
    position: absolute;
    left: 68px;
    top: 66px;
    width: 750px;
    height: 952px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .brand-name {
    font-size: 40px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #FFFFFF;
    line-height: 1;
  }
  .ver-pill {
    padding: 6px 13px;
    background: #FFFFFF;
    color: #0B0F17;
    font-size: 19px;
    font-weight: 800;
    letter-spacing: 0.02em;
    border-radius: 3px;
    line-height: 1;
  }
  .badge-red {
    padding: 7px 14px;
    background: #C8231B;
    color: #FFFFFF;
    font-size: 18px;
    font-weight: 700;
    border-radius: 3px;
    line-height: 1;
    box-shadow: 0 4px 16px rgba(200,35,27,0.38);
  }
  .badge-blue {
    padding: 7px 14px;
    background: rgba(20,70,160,0.34);
    border: 1.5px solid #3B82F6;
    color: #DBEAFE;
    font-size: 18px;
    font-weight: 700;
    border-radius: 3px;
    line-height: 1;
  }

  .hero-copy {
    margin-top: 8px;
  }
  .title-line-1 {
    font-size: 86px;
    font-weight: 800;
    line-height: 1.07;
    letter-spacing: -0.02em;
    color: #FFFFFF;
    text-shadow: 0 6px 26px rgba(0,0,0,0.45);
  }
  .title-line-2 {
    font-size: 92px;
    font-weight: 800;
    line-height: 1.08;
    letter-spacing: -0.025em;
    background: linear-gradient(105deg, #FF5A4E 0%, #FF823A 55%, #FFB347 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 6px 22px rgba(200, 35, 27, 0.25));
    margin-top: 4px;
  }
  .subtitle {
    margin-top: 22px;
    font-size: 26px;
    font-weight: 600;
    color: #CBD5E1;
    letter-spacing: 0.01em;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .subtitle-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: #FF6B5B;
    display: inline-block;
    flex-shrink: 0;
  }

  /* 2×3 Feature Overview Matrix */
  .feat-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    margin-top: 12px;
  }
  .feat-card {
    position: relative;
    background: linear-gradient(135deg, rgba(22, 30, 46, 0.94) 0%, rgba(16, 22, 34, 0.92) 100%);
    border: 1px solid rgba(148, 163, 184, 0.22);
    border-left: 5px solid var(--ac, #E03E36);
    padding: 18px 20px 18px 22px;
    border-radius: 4px;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.28);
  }
  .feat-title {
    font-size: 26px;
    font-weight: 800;
    color: #FFFFFF;
    line-height: 1.18;
    letter-spacing: -0.01em;
  }
  .feat-sub {
    margin-top: 6px;
    font-size: 18px;
    font-weight: 600;
    color: #94A3B8;
    line-height: 1.25;
  }
  .feat-tag {
    position: absolute;
    right: 14px;
    top: 16px;
    font-size: 13px;
    font-weight: 700;
    color: var(--ac, #E03E36);
    opacity: 0.92;
    letter-spacing: 0.04em;
  }

  /* Bottom action bar */
  .bottom-cta {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px 20px;
    background: rgba(15, 23, 42, 0.88);
    border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 4px;
    width: fit-content;
  }
  .cta-label {
    font-size: 19px;
    font-weight: 700;
    color: #94A3B8;
  }
  .cta-url {
    font-size: 22px;
    font-weight: 800;
    color: #60A5FA;
    letter-spacing: 0.01em;
  }
  .cta-sep {
    width: 1.5px;
    height: 20px;
    background: rgba(148,163,184,0.35);
  }
  .cta-lic {
    font-size: 18px;
    font-weight: 700;
    color: #E2E8F0;
  }

  /* ---- RIGHT VISUAL STAGE (x: 858..1860) ---- */
  .stage {
    position: absolute;
    left: 858px;
    top: 66px;
    width: 1002px;
    height: 920px;
  }

  .shot-card {
    position: absolute;
    border-radius: 6px;
    background: #FFFFFF;
    border: 2px solid rgba(255, 255, 255, 0.85);
    overflow: hidden;
    box-shadow:
      0 26px 64px rgba(0, 0, 0, 0.58),
      0 0 0 1px rgba(15, 23, 42, 0.35);
  }
  .shot-label {
    position: absolute;
    left: 14px;
    top: 12px;
    z-index: 10;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 14px;
    background: rgba(11, 15, 23, 0.90);
    border: 1.5px solid var(--lc, #C8231B);
    color: #FFFFFF;
    font-size: 17px;
    font-weight: 700;
    border-radius: 3px;
    box-shadow: 0 6px 18px rgba(0,0,0,0.42);
    letter-spacing: 0.01em;
  }
  .shot-dot {
    width: 9px;
    height: 9px;
    border-radius: 999px;
    background: var(--lc, #C8231B);
    display: inline-block;
  }
  .crop-box {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #FAF9F6;
  }
  .crop-box img {
    position: absolute;
    max-width: none;
    image-rendering: -webkit-optimize-contrast;
  }

  /* 1. Main Hero Card: Auto-Prediction Canvas (left) + 3D SN2 TS‡ (right), cleanly stitched side-by-side */
  .card-hero {
    left: 0;
    top: 0;
    width: 1002px;
    height: 556px;
    border-color: rgba(255, 255, 255, 0.92);
  }
  .hero-split {
    display: flex;
    width: 100%;
    height: 100%;
    background: #FAF9F6;
  }
  .hero-left-pane {
    position: relative;
    width: 672px;
    height: 100%;
    overflow: hidden;
    border-right: 2px solid #DEDAD0;
    background: #FAF9F6;
  }
  /* Crop 02_auto_predict/f_0071.jpg canvas x:205..1005 (800px), y:142..700 (558px) -> s = 0.84 */
  .hero-left-pane img {
    position: absolute;
    max-width: none;
    width: 1478px;
    height: 773px;
    left: -172px;
    top: -116px;
  }
  .hero-right-pane {
    position: relative;
    width: 330px;
    height: 100%;
    overflow: hidden;
    background: #F9F8F5;
  }
  /* Crop 3D TS‡ panel x:1138..1492 (354px), y:265..860 (595px) -> s = 0.935 */
  .hero-right-pane img {
    position: absolute;
    max-width: none;
    width: 1646px;
    height: 860px;
    left: -1072px;
    top: -242px;
  }
  .hero-3d-badge {
    position: absolute;
    right: 12px;
    top: 12px;
    z-index: 10;
    padding: 5px 11px;
    background: rgba(8, 145, 178, 0.92);
    color: #FFFFFF;
    font-size: 15px;
    font-weight: 800;
    border-radius: 3px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.28);
  }

  /* 2. Macro Lab PiP (Bottom Left) — dark optical round-bottom flask + live curve */
  .card-macro {
    left: 0;
    top: 584px;
    width: 530px;
    height: 292px;
    background: #FFFFFF;
    border-color: rgba(245, 158, 11, 0.88);
  }
  /* Full Macro Lab content crop (05_macro_lab/f_0075.jpg x:312..1448 = 1136px, y:212..710 = 498px) */
  .card-macro img {
    position: absolute;
    max-width: none;
    width: 822px;
    height: 430px;
    left: -146px;
    top: -72px;
  }
  .card-macro-dark {
    background: #FFFFFF;
  }

  /* 3. Periodic Table Heatmap PiP (Bottom Right, stops at y = 876 so Bilibili duration badge area stays completely clear!) */
  .card-periodic {
    left: 550px;
    top: 584px;
    width: 452px;
    height: 292px;
    border-color: rgba(236, 72, 153, 0.88);
  }
  /* Crop 08b_periodic/f_0040.jpg rows 1..6 (x:216..1518 = 1302px, y:560..878 = 318px) */
  .card-periodic .crop-box {
    background: #FFFFFF;
    position: relative;
  }
  .card-periodic img {
    position: absolute;
    max-width: none;
    width: 632px;
    height: 330px;
    left: -79px;
    top: -148px;
  }
  .periodic-caption {
    position: absolute;
    left: 0; right: 0; bottom: 0;
    padding: 8px 14px;
    background: linear-gradient(180deg, rgba(11,15,23,0) 0%, rgba(11,15,23,0.88) 42%, rgba(11,15,23,0.96) 100%);
    font-size: 16px;
    font-weight: 700;
    color: #FDE7F3;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .heat-legend {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: #CBD5E1;
  }
  .heat-bar {
    width: 72px;
    height: 9px;
    border-radius: 2px;
    background: linear-gradient(90deg, #E2E8F0 0%, #E79B7F 55%, #C95B3A 82%, #1D4ED8 100%);
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="grid-overlay"></div>
    <div class="top-stripe"></div>
    <div class="left-bar"></div>

    <!-- LEFT: Brand + Hook Headline + 2x3 Feature Overview + CTA -->
    <div class="left-col">
      <div class="brand-row">
        <svg width="62" height="62" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;box-shadow:0 6px 22px rgba(0,0,0,0.45)">
          <rect x="0" y="0" width="100" height="100" fill="#FFFFFF"/>
          <rect x="1.5" y="1.5" width="97" height="97" fill="none" stroke="#181715" stroke-width="3"/>
          <polyline points="16.5,67 50,52.5 83.5,67" fill="none" stroke="#000000" stroke-width="9" stroke-linecap="square" stroke-linejoin="miter"/>
          <circle cx="37.5" cy="32" r="7.2" fill="#FF0000"/>
          <circle cx="62.5" cy="32" r="7.2" fill="#FF0000"/>
        </svg>
        <span class="brand-name">Carbene</span>
        <span class="ver-pill">v1.0.0</span>
        <span class="badge-red">开源免费</span>
        <span class="badge-blue">本地离线</span>
      </div>

      <div class="hero-copy">
        <div class="title-line-1">在屏幕里</div>
        <div class="title-line-2">模拟化学反应</div>
        <div class="subtitle">
          <span class="subtitle-dot"></span>
          <span>学生与爱好者的开源化学实验室 · 零 Python 环境</span>
        </div>
      </div>

      <div class="feat-grid">
        <div class="feat-card" style="--ac:#EF4444">
          <span class="feat-tag">CORE</span>
          <div class="feat-title">自动反应推演</div>
          <div class="feat-sub">产物 · ΔG / 能垒 · 3D TS‡</div>
        </div>
        <div class="feat-card" style="--ac:#3B82F6">
          <span class="feat-tag">567K</span>
          <div class="feat-title">56.7 万离线库</div>
          <div class="feat-sub">多维筛选 · 中文物态与 GHS</div>
        </div>
        <div class="feat-card" style="--ac:#F59E0B">
          <span class="feat-tag">ODE</span>
          <div class="feat-title">宏观烧瓶仿真</div>
          <div class="feat-sub">转化率 · 温升曲线 · SOP</div>
        </div>
        <div class="feat-card" style="--ac:#14B8A6">
          <span class="feat-tag">50+189</span>
          <div class="feat-title">弯箭头与四谱</div>
          <div class="feat-sub">动态机理图谱 · NMR / IR</div>
        </div>
        <div class="feat-card" style="--ac:#EC4899">
          <span class="feat-tag">AME2020</span>
          <div class="feat-title">异构 · 核 · 周期律</div>
          <div class="feat-sub">图论枚举 · 衰变链 · 热图</div>
        </div>
        <div class="feat-card" style="--ac:#8B5CF6">
          <span class="feat-tag">MULTI</span>
          <div class="feat-title">全平台即开即用</div>
          <div class="feat-sub">Win / Mac / Linux / Android</div>
        </div>
      </div>

      <div class="bottom-cta">
        <span class="cta-label">在线试玩</span>
        <span class="cta-url">carbene.pages.dev</span>
        <span class="cta-sep"></span>
        <span class="cta-lic">AGPL-3.0</span>
      </div>
    </div>

    <!-- RIGHT: Real Software Screenshots Showcase -->
    <div class="stage">
      <!-- Main Hero Card -->
      <div class="shot-card card-hero">
        <div class="shot-label" style="--lc:#C8231B">
          <span class="shot-dot"></span>
          <span>实机画面 · 自动推演 Sₙ2 + 实时产物</span>
        </div>
        <div class="hero-3d-badge">3D 过渡态 TS‡</div>
        <div class="hero-split">
          <div class="hero-left-pane">
            <img src="${heroSrc}" alt="Auto Reaction Prediction" />
          </div>
          <div class="hero-right-pane">
            <img src="${heroSrc}" alt="3D Transition State" />
          </div>
        </div>
      </div>

      <!-- Macro Lab PiP -->
      <div class="shot-card card-macro">
        <div class="shot-label" style="--lc:#F59E0B">
          <span class="shot-dot"></span>
          <span>宏观实验 · 烧瓶与动力学</span>
        </div>
        <div class="crop-box card-macro-dark">
          <img src="${macroSrc}" alt="Macro Lab" />
        </div>
      </div>

      <!-- Periodic Table Heatmap PiP -->
      <div class="shot-card card-periodic">
        <div class="shot-label" style="--lc:#EC4899">
          <span class="shot-dot"></span>
          <span>118 元素周期律热图</span>
        </div>
        <div class="crop-box">
          <img src="${periodicSrc}" alt="Periodic Table Heatmap" />
        </div>
        <div class="periodic-caption">
          <span>Pauling / Allen / Mulliken</span>
          <span class="heat-legend">低 <span class="heat-bar"></span> 高</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildCover4x3Html({ heroSrc, macroSrc, periodicSrc }) {
  // Dedicated 1440 × 1080 (4:3) Bilibili cover — zero squish, full clarity at feed thumbnail size
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-Regular.woff2') format('woff2');
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-SemiBold.woff2') format('woff2');
    font-weight: 600 800;
    font-style: normal;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1440px;
    height: 1080px;
    overflow: hidden;
    background: #0B0F17;
    color: #F8FAFC;
    font-family: 'Sarasa UI SC', 'Microsoft YaHei', sans-serif;
  }
  .canvas {
    position: relative;
    width: 1440px;
    height: 1080px;
    background:
      radial-gradient(ellipse 680px 520px at 16% 20%, rgba(200, 35, 27, 0.25) 0%, rgba(200, 35, 27, 0) 68%),
      radial-gradient(ellipse 760px 580px at 84% 76%, rgba(20, 70, 160, 0.30) 0%, rgba(20, 70, 160, 0) 70%),
      radial-gradient(ellipse 460px 360px at 54% 10%, rgba(245, 158, 11, 0.11) 0%, rgba(245, 158, 11, 0) 72%),
      #0B0F17;
  }
  .grid-overlay {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(255,255,255,0.036) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.036) 1px, transparent 1px);
    background-size: 48px 48px;
    mask-image: radial-gradient(ellipse 94% 92% at 50% 50%, black 42%, transparent 100%);
    pointer-events: none;
  }
  .top-stripe {
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 6px;
    background: linear-gradient(90deg, #C8231B 0%, #F59E0B 34%, #1446A0 72%, #0891B2 100%);
  }
  .left-bar {
    position: absolute;
    left: 0; top: 6px; bottom: 0;
    width: 10px;
    background: linear-gradient(180deg, #C8231B 0%, #7F1D1D 52%, #1446A0 100%);
  }

  /* ---- TOP LEFT COPY (x:54..660, y:48..468) ---- */
  .tl-col {
    position: absolute;
    left: 54px;
    top: 48px;
    width: 606px;
    height: 420px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand-name {
    font-size: 34px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #FFFFFF;
    line-height: 1;
  }
  .ver-pill {
    padding: 5px 11px;
    background: #FFFFFF;
    color: #0B0F17;
    font-size: 16px;
    font-weight: 800;
    border-radius: 3px;
    line-height: 1;
  }
  .badge-red {
    padding: 6px 12px;
    background: #C8231B;
    color: #FFFFFF;
    font-size: 16px;
    font-weight: 700;
    border-radius: 3px;
    line-height: 1;
    box-shadow: 0 4px 14px rgba(200,35,27,0.38);
  }
  .badge-blue {
    padding: 6px 12px;
    background: rgba(20,70,160,0.34);
    border: 1.5px solid #3B82F6;
    color: #DBEAFE;
    font-size: 16px;
    font-weight: 700;
    border-radius: 3px;
    line-height: 1;
  }
  .title-line-1 {
    font-size: 76px;
    font-weight: 800;
    line-height: 1.06;
    letter-spacing: -0.02em;
    color: #FFFFFF;
    text-shadow: 0 6px 24px rgba(0,0,0,0.45);
  }
  .title-line-2 {
    font-size: 82px;
    font-weight: 800;
    line-height: 1.07;
    letter-spacing: -0.025em;
    background: linear-gradient(105deg, #FF5A4E 0%, #FF823A 55%, #FFB347 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 6px 20px rgba(200, 35, 27, 0.25));
    margin-top: 2px;
  }
  .subtitle {
    margin-top: 14px;
    font-size: 22px;
    font-weight: 600;
    color: #CBD5E1;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .subtitle-dot {
    width: 8px; height: 8px; border-radius: 999px;
    background: #FF6B5B; display: inline-block; flex-shrink: 0;
  }
  .bottom-cta {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    padding: 11px 18px;
    background: rgba(15, 23, 42, 0.88);
    border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 4px;
    width: fit-content;
  }
  .cta-label { font-size: 17px; font-weight: 700; color: #94A3B8; }
  .cta-url { font-size: 20px; font-weight: 800; color: #60A5FA; }
  .cta-sep { width: 1.5px; height: 18px; background: rgba(148,163,184,0.35); }
  .cta-lic { font-size: 16px; font-weight: 700; color: #E2E8F0; }

  /* ---- SHARED SHOT CARD ---- */
  .shot-card {
    position: absolute;
    border-radius: 6px;
    background: #FFFFFF;
    border: 2px solid rgba(255, 255, 255, 0.90);
    overflow: hidden;
    box-shadow:
      0 22px 54px rgba(0, 0, 0, 0.56),
      0 0 0 1px rgba(15, 23, 42, 0.35);
  }
  .shot-label {
    position: absolute;
    left: 12px; top: 10px;
    z-index: 10;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 5px 12px;
    background: rgba(11, 15, 23, 0.90);
    border: 1.5px solid var(--lc, #C8231B);
    color: #FFFFFF;
    font-size: 15px;
    font-weight: 700;
    border-radius: 3px;
    box-shadow: 0 5px 14px rgba(0,0,0,0.42);
  }
  .shot-dot {
    width: 8px; height: 8px; border-radius: 999px;
    background: var(--lc, #C8231B); display: inline-block;
  }
  .crop-box {
    position: relative;
    width: 100%; height: 100%;
    overflow: hidden;
    background: #FFFFFF;
  }
  .crop-box img { position: absolute; max-width: none; }

  /* ---- TOP RIGHT HERO (x:684..1388, y:48..468 => 704×420) ---- */
  .card-hero { left: 684px; top: 48px; width: 704px; height: 420px; }
  .hero-split { display: flex; width: 100%; height: 100%; background: #FAF9F6; }
  .hero-left-pane {
    position: relative; width: 468px; height: 100%;
    overflow: hidden; border-right: 2px solid #DEDAD0; background: #FAF9F6;
  }
  .hero-left-pane img {
    position: absolute; max-width: none;
    width: 1030px; height: 538px;
    left: -120px; top: -84px;
  }
  .hero-right-pane {
    position: relative; width: 236px; height: 100%;
    overflow: hidden; background: #F9F8F5;
  }
  .hero-right-pane img {
    position: absolute; max-width: none;
    width: 1173px; height: 613px;
    left: -762px; top: -168px;
  }
  .hero-3d-badge {
    position: absolute; right: 10px; top: 10px; z-index: 10;
    padding: 4px 10px; background: rgba(8, 145, 178, 0.92);
    color: #FFFFFF; font-size: 13px; font-weight: 800; border-radius: 3px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.28);
  }

  /* ---- MIDDLE FULL-WIDTH 3×2 FEATURE GRID (x:54..1388, y:492..696) ---- */
  .feat-grid {
    position: absolute;
    left: 54px; top: 492px;
    width: 1334px; height: 204px;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    grid-template-rows: repeat(2, 1fr);
    gap: 14px;
  }
  .feat-card {
    position: relative;
    background: linear-gradient(135deg, rgba(22, 30, 46, 0.95) 0%, rgba(16, 22, 34, 0.92) 100%);
    border: 1px solid rgba(148, 163, 184, 0.22);
    border-left: 5px solid var(--ac, #E03E36);
    padding: 16px 20px 16px 22px;
    border-radius: 4px;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28);
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .feat-title { font-size: 25px; font-weight: 800; color: #FFFFFF; line-height: 1.15; }
  .feat-sub { margin-top: 6px; font-size: 18px; font-weight: 600; color: #94A3B8; line-height: 1.2; }
  .feat-tag {
    position: absolute; right: 16px; top: 15px;
    font-size: 13px; font-weight: 700; color: var(--ac, #E03E36);
    letter-spacing: 0.04em;
  }

  /* ---- BOTTOM LEFT MACRO LAB (x:54..752, y:720..1026 => 698×306) ---- */
  .card-macro {
    left: 54px; top: 720px; width: 698px; height: 306px;
    border-color: rgba(245, 158, 11, 0.88);
  }
  .card-macro img {
    width: 1081px; height: 565px;
    left: -192px; top: -112px;
  }

  /* ---- BOTTOM RIGHT PERIODIC TABLE (x:774..1388, y:720..996 => 614×276, clear of Bilibili badge!) ---- */
  .card-periodic {
    left: 774px; top: 720px; width: 614px; height: 276px;
    border-color: rgba(236, 72, 153, 0.88);
  }
  .card-periodic img {
    width: 830px; height: 434px;
    left: -102px; top: -206px;
  }
  .periodic-caption {
    position: absolute; left: 0; right: 0; bottom: 0;
    padding: 8px 14px;
    background: linear-gradient(180deg, rgba(11,15,23,0) 0%, rgba(11,15,23,0.88) 42%, rgba(11,15,23,0.96) 100%);
    font-size: 15px; font-weight: 700; color: #FDE7F3;
    display: flex; align-items: center; justify-content: space-between;
  }
  .heat-legend { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: #CBD5E1; }
  .heat-bar {
    width: 72px; height: 9px; border-radius: 2px;
    background: linear-gradient(90deg, #E2E8F0 0%, #E79B7F 55%, #C95B3A 82%, #1D4ED8 100%);
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="grid-overlay"></div>
    <div class="top-stripe"></div>
    <div class="left-bar"></div>

    <div class="tl-col">
      <div class="brand-row">
        <svg width="54" height="54" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;box-shadow:0 6px 20px rgba(0,0,0,0.45)">
          <rect x="0" y="0" width="100" height="100" fill="#FFFFFF"/>
          <rect x="1.5" y="1.5" width="97" height="97" fill="none" stroke="#181715" stroke-width="3"/>
          <polyline points="16.5,67 50,52.5 83.5,67" fill="none" stroke="#000000" stroke-width="9" stroke-linecap="square" stroke-linejoin="miter"/>
          <circle cx="37.5" cy="32" r="7.2" fill="#FF0000"/>
          <circle cx="62.5" cy="32" r="7.2" fill="#FF0000"/>
        </svg>
        <span class="brand-name">Carbene</span>
        <span class="ver-pill">v1.0.0</span>
        <span class="badge-red">开源免费</span>
        <span class="badge-blue">本地离线</span>
      </div>

      <div>
        <div class="title-line-1">在屏幕里</div>
        <div class="title-line-2">模拟化学反应</div>
        <div class="subtitle">
          <span class="subtitle-dot"></span>
          <span>学生与爱好者的开源化学实验室 · 零 Python 环境</span>
        </div>
      </div>

      <div class="bottom-cta">
        <span class="cta-label">在线试玩</span>
        <span class="cta-url">carbene.pages.dev</span>
        <span class="cta-sep"></span>
        <span class="cta-lic">AGPL-3.0</span>
      </div>
    </div>

    <div class="shot-card card-hero">
      <div class="shot-label" style="--lc:#C8231B">
        <span class="shot-dot"></span>
        <span>自动推演 Sₙ2 + 实时产物</span>
      </div>
      <div class="hero-3d-badge">3D 过渡态 TS‡</div>
      <div class="hero-split">
        <div class="hero-left-pane"><img src="${heroSrc}" alt="Auto Reaction Prediction" /></div>
        <div class="hero-right-pane"><img src="${heroSrc}" alt="3D Transition State" /></div>
      </div>
    </div>

    <div class="feat-grid">
      <div class="feat-card" style="--ac:#EF4444">
        <span class="feat-tag">CORE</span>
        <div class="feat-title">自动反应推演</div>
        <div class="feat-sub">产物 · ΔG / 能垒 · 3D TS‡</div>
      </div>
      <div class="feat-card" style="--ac:#3B82F6">
        <span class="feat-tag">567K</span>
        <div class="feat-title">56.7 万离线库</div>
        <div class="feat-sub">多维筛选 · 中文物态与 GHS</div>
      </div>
      <div class="feat-card" style="--ac:#F59E0B">
        <span class="feat-tag">ODE</span>
        <div class="feat-title">宏观烧瓶仿真</div>
        <div class="feat-sub">转化率 · 温升曲线 · SOP</div>
      </div>
      <div class="feat-card" style="--ac:#14B8A6">
        <span class="feat-tag">50+189</span>
        <div class="feat-title">弯箭头与四谱</div>
        <div class="feat-sub">动态机理图谱 · NMR / IR</div>
      </div>
      <div class="feat-card" style="--ac:#EC4899">
        <span class="feat-tag">AME2020</span>
        <div class="feat-title">异构 · 核 · 周期律</div>
        <div class="feat-sub">图论枚举 · 衰变链 · 热图</div>
      </div>
      <div class="feat-card" style="--ac:#8B5CF6">
        <span class="feat-tag">MULTI</span>
        <div class="feat-title">全平台即开即用</div>
        <div class="feat-sub">Win / Mac / Linux / Android</div>
      </div>
    </div>

    <div class="shot-card card-macro">
      <div class="shot-label" style="--lc:#F59E0B">
        <span class="shot-dot"></span>
        <span>宏观实验 · 烧瓶与动力学曲线</span>
      </div>
      <div class="crop-box"><img src="${macroSrc}" alt="Macro Lab" /></div>
    </div>

    <div class="shot-card card-periodic">
      <div class="shot-label" style="--lc:#EC4899">
        <span class="shot-dot"></span>
        <span>118 元素周期律热图</span>
      </div>
      <div class="crop-box"><img src="${periodicSrc}" alt="Periodic Table Heatmap" /></div>
      <div class="periodic-caption">
        <span>Pauling / Allen / Mulliken</span>
        <span class="heat-legend">低 <span class="heat-bar"></span> 高</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function startFontServer(pages) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath.startsWith('/fonts/')) {
        const fp = path.join(fontsDir, urlPath.slice('/fonts/'.length));
        if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
          res.writeHead(200, { 'Content-Type': 'font/woff2' });
          fs.createReadStream(fp).pipe(res);
          return;
        }
      }
      if (pages[urlPath]) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(pages[urlPath]);
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function capturePage(cdp, url, width, height, outFile, copyFile) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url });
  await sleep(300);
  const fontInfo = await cdp.evalVal(`(async () => {
    await document.fonts.ready;
    const imgs = Array.from(document.querySelectorAll('img'));
    await Promise.all(imgs.map(im => im.complete ? null : new Promise(r => { im.onload = r; im.onerror = r; })));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return Array.from(document.fonts).map(f => f.family + ':' + f.weight + ':' + f.status);
  })()`);
  await sleep(220);
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'));
  fs.copyFileSync(outFile, copyFile);
  console.log(`  [saved] ${width}×${height} -> ${copyFile} (${(fs.statSync(outFile).size / 1024).toFixed(1)} KB) fonts=${JSON.stringify(fontInfo)}`);
}

async function main() {
  const edgeBin = findEdgeBinary();
  if (!edgeBin) throw new Error('Edge/Chrome not found');

  console.log('Loading real promo frames...');
  const heroSrc = pickClipFrameDataUrl('02_auto_predict', 135);
  const macroSrc = pickClipFrameDataUrl('05_macro_lab', 130);
  const periodicSrc = pickClipFrameDataUrl('08b_periodic', 75);

  const pages = {
    '/cover_16x9.html': buildCoverHtml({ heroSrc, macroSrc, periodicSrc }),
    '/cover_4x3.html': buildCover4x3Html({ heroSrc, macroSrc, periodicSrc }),
  };

  const { server, port } = await startFontServer(pages);
  const debugPort = 9480 + Math.floor(Math.random() * 300);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbene-cover-'));
  const edgeProc = spawn(edgeBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    '--window-size=1920,1080',
    'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  try {
    const page = await waitForDebugEndpoint(debugPort);
    cdp = new CdpClient(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    await capturePage(cdp, `http://127.0.0.1:${port}/cover_16x9.html`, 1920, 1080, out16x9Path, copy16x9Dest);
    await capturePage(cdp, `http://127.0.0.1:${port}/cover_4x3.html`, 1440, 1080, out4x3Path, copy4x3Dest);
    if (fs.existsSync(legacyCopyDest)) fs.unlinkSync(legacyCopyDest);
  } finally {
    if (cdp) cdp.close();
    edgeProc.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('COVER RENDER FAILED:', err);
  process.exit(1);
});
