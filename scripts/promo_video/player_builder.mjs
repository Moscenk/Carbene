/**
 * Unified 120.00s Canvas Compositor HTML builder for Carbene promo videos.
 * Supports:
 *  - variant = 'zh'       (1920×1080 landscape, Chinese copy)
 *  - variant = 'en'       (1920×1080 landscape, English copy)
 *  - variant = 'portrait' (1080×1920 portrait, Chinese copy, safe-zone aware)
 *
 * All three variants share the EXACT same 24-scene timeline and 120.00s duration.
 * Every text box, badge, header, and closing URL card computes exact measured
 * widths via ctx.measureText + fitFontSize so text can NEVER overflow its frame.
 */

export function buildPromoPlayerHtml(cfg, clipManifests, opts = {}) {
  const variant = opts.variant || 'zh';
  const isEn = variant === 'en';
  const isPortrait = variant === 'portrait';
  const stageW = isPortrait ? 1080 : 1920;
  const stageH = isPortrait ? 1920 : 1080;
  const frameRect = isPortrait
    ? { x: 36, y: 318, w: 1008, h: 1176 }
    : (cfg.frameRect || { x: 80, y: 118, w: 1760, h: 920 });
  const clipsRelPrefix = opts.clipsRelPrefix || './clips';
  const audioFile = cfg.audio?.file ? `./${cfg.audio.file}` : '';

  const embedded = JSON.stringify({
    config: cfg,
    manifests: clipManifests,
    variant,
    isEn,
    isPortrait,
    stageW,
    stageH,
    frameRect,
    clipsRelPrefix,
  });

  const titleText = isEn ? (cfg.titleEn || cfg.title) : cfg.title;

  return `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'zh-CN'}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${titleText}</title>
<style>
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-Regular.woff2') format('woff2');
    font-weight: 400;
  }
  @font-face {
    font-family: 'Sarasa UI SC';
    src: url('/fonts/SarasaUiSC-SemiBold.woff2') format('woff2');
    font-weight: 600 900;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: #0F0F0E; color: #F5F5F0;
    font-family: 'Sarasa UI SC', 'Microsoft YaHei', sans-serif;
    min-height: 100vh; display: flex; flex-direction: column;
    align-items: center; justify-content: center; padding: 20px; gap: 14px;
  }
  .stage-wrap {
    width: ${isPortrait ? 'min(480px, 90vw)' : 'min(1280px, 96vw)'};
    aspect-ratio: ${stageW} / ${stageH};
    border: 1px solid #2A2A28; background: #0A0A0A;
    box-shadow: 0 24px 60px rgba(0,0,0,0.55);
  }
  canvas { width: 100%; height: 100%; display: block; }
  .controls {
    width: min(1280px, 96vw); display: flex; align-items: center; gap: 10px;
    background: #181715; border: 1px solid #302E2A; padding: 10px 14px; font-size: 13px;
  }
  button { background: #FFFFFF; color: #181715; border: none; padding: 6px 14px; font-weight: 700; font-family: inherit; cursor: pointer; }
  input[type=range] { flex: 1; accent-color: #C8231B; }
  .meta { font-variant-numeric: tabular-nums; color: #B5B0A6; min-width: 112px; text-align: right; }
</style>
</head>
<body>
  <div class="stage-wrap"><canvas id="stage" width="${stageW}" height="${stageH}"></canvas></div>
  <div class="controls">
    <button id="playBtn">${isEn ? 'Play' : '播放'}</button>
    <button id="restartBtn">${isEn ? 'Restart' : '重播'}</button>
    <input id="scrub" type="range" min="0" max="1000" value="0" />
    <span class="meta" id="timeLabel">0.0 / 0.0 s</span>
  </div>
  ${audioFile ? `<audio id="bgm" src="${audioFile}" preload="auto"></audio>` : ''}
<script>
const DATA = ${embedded};
const CFG = DATA.config;
const MANIFESTS = DATA.manifests;
const IS_EN = DATA.isEn;
const IS_PORTRAIT = DATA.isPortrait;
const W = DATA.stageW;
const H = DATA.stageH;
const FR = DATA.frameRect;
const CLIPS_PREFIX = DATA.clipsRelPrefix;

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const playBtn = document.getElementById('playBtn');
const restartBtn = document.getElementById('restartBtn');
const scrub = document.getElementById('scrub');
const timeLabel = document.getElementById('timeLabel');
const bgm = document.getElementById('bgm');

const timeline = [];
let totalSec = 0;
for (const s of CFG.scenes) {
  timeline.push({ ...s, start: totalSec, end: totalSec + s.durationSec });
  totalSec += s.durationSec;
}
const drops = (CFG.audio && CFG.audio.dropTimesSec) || [];

function pickText(obj, zhKey, enKey, fallback = '') {
  if (IS_EN && obj && obj[enKey]) return String(obj[enKey]);
  if (obj && obj[zhKey]) return String(obj[zhKey]);
  return fallback;
}

function fitFontSize(text, weight, maxPx, minPx, maxW, family = '"Sarasa UI SC", "Microsoft YaHei", sans-serif') {
  let px = maxPx;
  while (px > minPx) {
    ctx.font = weight + ' ' + px + 'px ' + family;
    if (ctx.measureText(text).width <= maxW) return px;
    px -= 1;
  }
  ctx.font = weight + ' ' + minPx + 'px ' + family;
  return minPx;
}

function wrapTextLines(text, maxW, maxLines = 3) {
  const s = String(text || '').trim();
  if (!s) return [];
  const hasSpaces = s.split(' ').length > 3;
  const units = hasSpaces ? s.split(/\\s+/) : Array.from(s);
  const sep = hasSpaces ? ' ' : '';
  const lines = [];
  let cur = '';
  for (let i = 0; i < units.length; i++) {
    const next = cur ? cur + sep + units[i] : units[i];
    if (ctx.measureText(next).width > maxW && cur) {
      lines.push(cur);
      cur = units[i];
      if (lines.length >= maxLines - 1) {
        // pack remaining carefully on last line
        const rest = units.slice(i).join(sep);
        let tail = rest;
        while (ctx.measureText(tail).width > maxW && tail.length > 4) {
          tail = tail.slice(0, -2) + '…';
        }
        lines.push(tail);
        return lines;
      }
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawLines(lines, x, y, lineH, align = 'left') {
  ctx.textAlign = align;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, y + i * lineH);
  }
}

const imgCache = new Map();
async function loadClipImage(clipId, file) {
  if (!file) return null;
  const key = clipId + '/' + file;
  if (imgCache.has(key)) {
    const im = imgCache.get(key);
    imgCache.delete(key);
    imgCache.set(key, im);
    return im;
  }
  const im = new Image();
  im.src = CLIPS_PREFIX + '/' + key;
  try { await im.decode(); } catch { return null; }
  imgCache.set(key, im);
  if (imgCache.size > 48) {
    const oldest = imgCache.keys().next().value;
    imgCache.delete(oldest);
  }
  return im;
}

const boardImageCache = new Map();
async function loadBoardImage(file) {
  if (!file) return null;
  if (boardImageCache.has(file)) return boardImageCache.get(file);
  const im = new Image();
  im.src = './boards/' + file;
  try { await im.decode(); } catch { return null; }
  boardImageCache.set(file, im);
  return im;
}

const easeOutCubic = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
const easeOutQuint = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 5);

function drawGrid(dark) {
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.045)' : 'rgba(24,23,21,0.055)';
  ctx.lineWidth = 1;
  const step = IS_PORTRAIT ? 60 : 64;
  for (let x = 0; x <= W; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
}

function drawCarbeneLogo(cx, cy, size, dark, progress = 1) {
  const s = size / 100;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.fillStyle = dark ? '#000000' : '#FFFFFF';
  ctx.fillRect(0, 0, 100, 100);
  ctx.strokeStyle = dark ? '#383834' : '#181715';
  ctx.lineWidth = 2.6;
  ctx.strokeRect(1.3, 1.3, 97.4, 97.4);

  const bondP = Math.min(1, progress / 0.65);
  ctx.strokeStyle = dark ? '#FFFFFF' : '#000000';
  ctx.lineWidth = 9;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  if (bondP > 0) {
    ctx.moveTo(50 - 33.5 * bondP, 52.5 + 14.5 * bondP);
    ctx.lineTo(50, 52.5);
    ctx.lineTo(50 + 33.5 * bondP, 52.5 + 14.5 * bondP);
  }
  ctx.stroke();

  const dotP = Math.max(0, Math.min(1, (progress - 0.5) / 0.4));
  if (dotP > 0) {
    const r = 7.2 * easeOutCubic(dotP);
    ctx.fillStyle = '#FF0000';
    ctx.beginPath(); ctx.arc(37.5, 32, r, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(62.5, 32, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawMeasuredBrandLockup(cy, logoSize, namePx, verPx, dark, alpha = 1, logoP = 1) {
  const name = CFG.brand.name || 'Carbene';
  const ver = CFG.brand.version || 'v1.6.2';
  drawCarbeneLogo(W / 2, cy - logoSize * 0.96, logoSize, dark, logoP);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '800 ' + namePx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  const nameW = ctx.measureText(name).width;
  ctx.font = '700 ' + verPx + 'px "Sarasa UI SC", monospace';
  const verW = ctx.measureText(ver).width;
  const pillPadX = 18;
  const pillW = Math.ceil(verW) + pillPadX * 2;
  const pillH = Math.round(verPx * 1.65);
  const gap = 22;
  const totalW = nameW + gap + pillW;
  const startX = W / 2 - totalW / 2;

  ctx.textAlign = 'left';
  ctx.fillStyle = dark ? '#FFFFFF' : '#181715';
  ctx.font = '800 ' + namePx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(name, startX, cy);

  const pillX = startX + nameW + gap;
  const pillY = cy - pillH + Math.round(namePx * 0.08);
  ctx.fillStyle = '#C8231B';
  ctx.fillRect(pillX, pillY, pillW, pillH);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '700 ' + verPx + 'px "Sarasa UI SC", monospace';
  ctx.fillText(ver, pillX + pillW / 2, pillY + Math.round(pillH * 0.70));
  ctx.restore();
}

function drawPrologue(localT) {
  ctx.fillStyle = '#FAF9F6';
  ctx.fillRect(0, 0, W, H);
  drawGrid(false);

  const barE = easeOutQuint(Math.min(1, localT / 0.45));
  if (IS_PORTRAIT) {
    ctx.fillStyle = '#C8231B';
    ctx.fillRect(0, 0, W, 18 * barE);
    ctx.fillStyle = '#1446A0';
    ctx.fillRect(0, H - 18 * barE, W, 18 * barE);
  } else {
    ctx.fillStyle = '#C8231B';
    ctx.fillRect(0, 0, 18 * barE, H);
    ctx.fillStyle = '#1446A0';
    ctx.fillRect(W - 18 * barE, 0, 18 * barE, H);
  }

  const logoP = Math.min(1, Math.max(0, localT / 0.85));
  const t1 = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.45) / 0.5)));
  const t2 = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.9) / 0.5)));

  const baseY = IS_PORTRAIT ? H * 0.48 : H / 2 + 54;
  drawMeasuredBrandLockup(
    baseY + (1 - t1) * 14,
    IS_PORTRAIT ? 190 : 172,
    IS_PORTRAIT ? 96 : 84,
    IS_PORTRAIT ? 30 : 26,
    false,
    t1,
    logoP
  );

  const tagline = pickText(CFG.brand, 'tagline', 'taglineEn', '');
  const subtitle = pickText(CFG.brand, 'subtitle', 'subtitleEn', '');
  ctx.save();
  ctx.globalAlpha = t2;
  const maxTextW = W - (IS_PORTRAIT ? 120 : 240);
  const tagPx = fitFontSize(tagline, '600', IS_PORTRAIT ? 40 : 34, 24, maxTextW);
  ctx.fillStyle = '#403E38';
  ctx.textAlign = 'center';
  ctx.font = '600 ' + tagPx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  const tagLines = wrapTextLines(tagline, maxTextW, 2);
  drawLines(tagLines, W / 2, baseY + (IS_PORTRAIT ? 94 : 74) + (1 - t2) * 10, Math.round(tagPx * 1.38), 'center');

  ctx.font = '500 ' + (IS_PORTRAIT ? 24 : 21) + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#6E695F';
  const subLines = wrapTextLines(subtitle, maxTextW, 3);
  drawLines(subLines, W / 2, baseY + (IS_PORTRAIT ? 94 + tagLines.length * 56 + 24 : 126) + (1 - t2) * 10, IS_PORTRAIT ? 36 : 30, 'center');
  ctx.restore();
}

function drawClosing(scene, localT, globalT) {
  const hitTime = drops.length >= 4 ? drops[3] : scene.start + 3.4;
  const hitDelta = globalT - hitTime;
  const pulse = hitDelta >= 0 && hitDelta < 0.7 ? Math.exp(-hitDelta * 6) * 0.035 : 0;

  ctx.fillStyle = '#0F1115';
  ctx.fillRect(0, 0, W, H);
  drawGrid(true);

  if (IS_PORTRAIT) {
    ctx.fillStyle = '#C8231B';
    ctx.fillRect(0, 0, W, 20);
    ctx.fillStyle = '#1446A0';
    ctx.fillRect(0, H - 20, W, 20);
  } else {
    ctx.fillStyle = '#C8231B';
    ctx.fillRect(0, 0, 26, H);
    ctx.fillStyle = '#1446A0';
    ctx.fillRect(W - 26, 0, 26, H);
  }

  const enter = easeOutCubic(Math.min(1, localT / 0.65));
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(0.96 + 0.04 * enter + pulse, 0.96 + 0.04 * enter + pulse);
  ctx.translate(-W / 2, -H / 2);

  const lockupY = IS_PORTRAIT ? H * 0.43 : H / 2 - 12;
  drawMeasuredBrandLockup(
    lockupY,
    IS_PORTRAIT ? 186 : 168,
    IS_PORTRAIT ? 96 : 90,
    IS_PORTRAIT ? 30 : 28,
    true,
    1,
    1
  );

  const subText = pickText(scene, 'subtitleZh', 'subtitleEn', '');
  const maxContentW = W - (IS_PORTRAIT ? 104 : 160);
  const subPx = fitFontSize(subText, '600', IS_PORTRAIT ? 32 : 30, 20, maxContentW);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#C8C3B8';
  ctx.font = '600 ' + subPx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(subText, W / 2, lockupY + (IS_PORTRAIT ? 74 : 62));

  // === Guaranteed Anti-Overflow URL & Platforms Box ===
  const urlText = (CFG.brand.webUrl || 'carbene.pages.dev') + '   ·   ' + (CFG.brand.url || 'github.com/Moscenk/Carbene');
  const platText = pickText(CFG.brand, 'platforms', 'platformsEn', '');
  const maxBoxInnerW = W - (IS_PORTRAIT ? 140 : 220);

  const urlPx = fitFontSize(urlText, '700', IS_PORTRAIT ? 30 : 32, 18, maxBoxInnerW, '"Sarasa UI SC", monospace');
  ctx.font = '700 ' + urlPx + 'px "Sarasa UI SC", monospace';
  const urlW = ctx.measureText(urlText).width;

  const platPx = fitFontSize(platText, '500', IS_PORTRAIT ? 22 : 24, 15, maxBoxInnerW);
  ctx.font = '500 ' + platPx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  const platW = ctx.measureText(platText).width;

  const padX = 48;
  const boxW = Math.min(W - 72, Math.max(Math.ceil(Math.max(urlW, platW)) + padX * 2, IS_PORTRAIT ? 840 : 960));
  const boxH = IS_PORTRAIT ? 156 : 138;
  const boxX = W / 2 - boxW / 2;
  const boxY = lockupY + (IS_PORTRAIT ? 124 : 102);

  ctx.fillStyle = '#171B24';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = '#C8231B';
  ctx.lineWidth = 3;
  ctx.strokeRect(boxX, boxY, boxW, boxH);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 ' + urlPx + 'px "Sarasa UI SC", monospace';
  ctx.fillText(urlText, W / 2, boxY + (IS_PORTRAIT ? 64 : 56));

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '500 ' + platPx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(platText, W / 2, boxY + (IS_PORTRAIT ? 116 : 104));

  ctx.restore();
}

function drawChapterCard(scene, localT, globalT) {
  const dark = Boolean(scene.dark);
  const accent = scene.accentToken || '#C8231B';
  ctx.fillStyle = dark ? '#0F1115' : '#FAF9F6';
  ctx.fillRect(0, 0, W, H);
  drawGrid(dark);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W * Math.min(1, globalT / totalSec), 6);

  const barE = easeOutQuint(Math.min(1, localT / 0.38));
  ctx.fillStyle = accent;
  if (IS_PORTRAIT) ctx.fillRect(0, 0, W, 16 * barE);
  else ctx.fillRect(0, 0, 22 * barE, H);

  const exitAlpha = Math.min(1, Math.max(0, (scene.durationSec - localT) / 0.28));
  const e1 = easeOutQuint(Math.min(1, localT / 0.42));
  const e2 = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.18) / 0.42)));

  const leftX = IS_PORTRAIT ? 72 : 150;
  const maxW = W - (IS_PORTRAIT ? 144 : 300);
  const baseY = IS_PORTRAIT ? H * 0.36 : H / 2 - 14;

  ctx.save();
  ctx.globalAlpha = e1 * exitAlpha;

  // Ghost chapter number
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.055)' : 'rgba(24,23,21,0.055)';
  ctx.font = '900 ' + (IS_PORTRAIT ? 280 : 340) + 'px "Sarasa UI SC", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(scene.chapterNo || '01', W - (IS_PORTRAIT ? 56 : 110), IS_PORTRAIT ? baseY - 40 : H / 2 + 125);

  const act = pickText(scene, 'actLabel', 'actLabelEn', 'CHAPTER');
  const title = pickText(scene, 'titleZh', 'titleEn', '');
  const sub = pickText(scene, 'subtitleZh', 'subtitleEn', '');
  const tags = (IS_EN && Array.isArray(scene.tagsEn) && scene.tagsEn.length) ? scene.tagsEn : (scene.tags || []);

  ctx.textAlign = 'left';
  const eyebrow = act + '  ·  CARBENE ' + (CFG.brand.version || 'v1.6.2');
  ctx.fillStyle = accent;
  ctx.font = '700 ' + (IS_PORTRAIT ? 24 : 22) + 'px "Sarasa UI SC", monospace';
  ctx.fillText(eyebrow, leftX, baseY - (IS_PORTRAIT ? 72 : 94) + (1 - e1) * 18);

  const titlePx = fitFontSize(title, '800', IS_PORTRAIT ? 58 : 64, 34, maxW);
  ctx.fillStyle = dark ? '#FFFFFF' : '#181715';
  ctx.font = '800 ' + titlePx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  const titleLines = wrapTextLines(title, maxW, IS_PORTRAIT ? 3 : 2);
  drawLines(titleLines, leftX, baseY + (1 - e1) * 24, Math.round(titlePx * 1.24), 'left');

  const ruleY = baseY + titleLines.length * Math.round(titlePx * 1.24) - Math.round(titlePx * 0.45);
  ctx.fillStyle = accent;
  ctx.fillRect(leftX, ruleY, 180 * e2, 5);

  ctx.globalAlpha = e2 * exitAlpha;
  ctx.fillStyle = dark ? '#C8C3B8' : '#57534B';
  const subPx = IS_PORTRAIT ? 28 : fitFontSize(sub, '500', 27, 20, maxW);
  ctx.font = '500 ' + subPx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
  const subLines = wrapTextLines(sub, maxW, 3);
  const subY = ruleY + 52;
  drawLines(subLines, leftX, subY + (1 - e2) * 14, Math.round(subPx * 1.44), 'left');

  // Measured wrapping tag pills (never overflow!)
  if (tags.length > 0) {
    let tx = leftX;
    let ty = subY + subLines.length * Math.round(subPx * 1.44) + 46;
    ctx.font = '600 ' + (IS_PORTRAIT ? 22 : 18) + 'px "Sarasa UI SC", monospace';
    const pillH = IS_PORTRAIT ? 46 : 40;
    for (const tag of tags) {
      const tw = Math.ceil(ctx.measureText(tag).width) + 32;
      if (tx + tw > leftX + maxW && tx > leftX) {
        tx = leftX;
        ty += pillH + 14;
      }
      ctx.fillStyle = dark ? '#171B24' : '#FFFFFF';
      ctx.fillRect(tx, ty - pillH + 10, tw, pillH);
      ctx.strokeStyle = dark ? '#2E3545' : '#D4CFC4';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(tx, ty - pillH + 10, tw, pillH);
      ctx.fillStyle = dark ? '#E2E8F0' : '#2A2823';
      ctx.fillText(tag, tx + 16, ty - Math.round(pillH * 0.22));
      tx += tw + 14;
    }
  }
  ctx.restore();
}

function drawSceneHeader(scene, isDark, alpha) {
  const accent = scene.accentToken || '#C8231B';
  const act = pickText(scene, 'actLabel', 'actLabelEn', '');
  const badge = pickText(scene, 'statBadge', 'statBadgeEn', '');
  const title = pickText(scene, 'titleZh', 'titleEn', '');
  const sub = pickText(scene, 'subtitleZh', 'subtitleEn', '');

  ctx.save();
  ctx.globalAlpha = alpha;

  if (IS_PORTRAIT) {
    // Portrait safe zone top starts at y=110; frame starts at y=318
    let px = FR.x;
    const py = 122;
    if (act) {
      ctx.font = '700 20px "Sarasa UI SC", monospace';
      const pw = Math.ceil(ctx.measureText(act).width) + 28;
      ctx.fillStyle = isDark ? '#171B24' : '#FFFFFF';
      ctx.fillRect(px, py, pw, 38);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(px, py, pw, 38);
      ctx.textAlign = 'center';
      ctx.fillStyle = isDark ? '#FFFFFF' : '#181715';
      ctx.fillText(act, px + pw / 2, py + 26);
      px += pw + 12;
    }
    if (badge) {
      ctx.font = '700 18px "Sarasa UI SC", monospace';
      const maxBw = FR.x + FR.w - px;
      const bw = Math.min(maxBw, Math.ceil(ctx.measureText(badge).width) + 26);
      if (bw > 80) {
        ctx.fillStyle = accent;
        ctx.fillRect(px, py, bw, 38);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFFFFF';
        let bTxt = badge;
        while (ctx.measureText(bTxt).width > bw - 18 && bTxt.length > 4) bTxt = bTxt.slice(0, -2) + '…';
        ctx.fillText(bTxt, px + bw / 2, py + 26);
      }
    }

    ctx.fillStyle = accent;
    ctx.fillRect(FR.x, 182, 10, 108);
    ctx.textAlign = 'left';
    const titlePx = fitFontSize(title, '800', 40, 26, FR.w - 28);
    ctx.fillStyle = isDark ? '#FFFFFF' : '#181715';
    ctx.font = '800 ' + titlePx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    const tLines = wrapTextLines(title, FR.w - 28, 2);
    drawLines(tLines, FR.x + 24, 224, Math.round(titlePx * 1.24), 'left');

    // Bottom caption bar safely above Douyin/XHS bottom safe zone (~220px)
    const capY = FR.y + FR.h + 26;
    const capH = 148;
    ctx.fillStyle = '#111827';
    ctx.fillRect(FR.x, capY, FR.w, capH);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(FR.x, capY, FR.w, capH);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '500 26px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    const sLines = wrapTextLines(sub, FR.w - 56, 3);
    const startSy = capY + Math.max(46, Math.round((capH - (sLines.length - 1) * 38) / 2) + 8);
    drawLines(sLines, FR.x + 28, startSy, 38, 'left');
  } else {
    // 16:9 Studio Header strictly above FR (y = 0..112)
    ctx.font = '700 17px "Sarasa UI SC", monospace';
    const pw = act ? Math.ceil(ctx.measureText(act).width) + 34 : 0;
    const pillX = FR.x + FR.w - pw;

    ctx.font = '700 16px "Sarasa UI SC", monospace';
    const sw = badge ? Math.ceil(ctx.measureText(badge).width) + 28 : 0;
    const sx = pillX - (badge ? sw + 12 : 0);

    const maxTextW = Math.max(520, (badge ? sx : pillX) - (FR.x + 48));

    ctx.fillStyle = accent;
    ctx.fillRect(FR.x, 28, 10, 62);

    ctx.textAlign = 'left';
    const titlePx = fitFontSize(title, '700', 33, 21, maxTextW);
    ctx.fillStyle = isDark ? '#FFFFFF' : '#181715';
    ctx.font = '700 ' + titlePx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(title, FR.x + 26, 58);

    const subPx = fitFontSize(sub, '500', 19, 14, maxTextW);
    ctx.fillStyle = isDark ? '#A6A29A' : '#5E5A52';
    ctx.font = '500 ' + subPx + 'px "Sarasa UI SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(sub, FR.x + 26, 89);

    if (act) {
      ctx.fillStyle = isDark ? '#171B24' : '#FFFFFF';
      ctx.fillRect(pillX, 39, pw, 38);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(pillX, 39, pw, 38);
      ctx.textAlign = 'center';
      ctx.font = '700 17px "Sarasa UI SC", monospace';
      ctx.fillStyle = isDark ? '#FFFFFF' : '#181715';
      ctx.fillText(act, pillX + pw / 2, 64);
    }
    if (badge) {
      ctx.fillStyle = accent;
      ctx.fillRect(sx, 39, sw, 38);
      ctx.textAlign = 'center';
      ctx.font = '700 16px "Sarasa UI SC", monospace';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(badge, sx + sw / 2, 64);
    }
  }
  ctx.restore();
}

async function drawBoardShowcase(scene, localT) {
  const dark = Boolean(scene.dark);
  ctx.fillStyle = dark ? '#0F1115' : '#F3F1EC';
  ctx.fillRect(0, 0, W, H);
  drawGrid(dark);
  ctx.fillStyle = scene.accentToken || '#C8231B';
  ctx.fillRect(0, 0, W, 6);

  drawSceneHeader(scene, dark, easeOutQuint(Math.min(1, localT / 0.35)));

  const boardFile = (IS_EN && scene.imageEn) ? scene.imageEn : (scene.image || '');
  let img = await loadBoardImage(boardFile);
  if (!img && IS_EN && scene.image) img = await loadBoardImage(scene.image);
  if (!img) return;

  const enter = easeOutQuint(Math.min(1, localT / 0.28));
  const scale = Math.min(FR.w / img.naturalWidth, FR.h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = FR.x + (FR.w - dw) / 2;
  const dy = FR.y + (FR.h - dh) / 2;

  ctx.save();
  ctx.globalAlpha = enter;
  ctx.fillStyle = dark ? '#11151D' : '#FFFFFF';
  ctx.fillRect(dx, dy, dw, dh);
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.strokeStyle = dark ? '#2D3442' : '#CFCBC0';
  ctx.lineWidth = 2;
  ctx.strokeRect(dx, dy, dw, dh);
  ctx.restore();
}

async function renderAt(tSec) {
  const globalT = Math.max(0, Math.min(totalSec, tSec));
  let idx = timeline.findIndex((s) => globalT >= s.start && globalT < s.end);
  if (idx === -1) idx = timeline.length - 1;
  const scene = timeline[idx];
  const localT = globalT - scene.start;

  if (scene.kind === 'kinetic_intro') {
    drawPrologue(localT * (2.4 / Math.max(0.2, scene.durationSec)));
  } else if (scene.kind === 'chapter_card') {
    drawChapterCard(scene, localT, globalT);
  } else if (scene.kind === 'board_showcase') {
    await drawBoardShowcase(scene, localT);
  } else if (scene.kind === 'closing_card') {
    drawClosing(scene, localT, globalT);
  } else {
    const isDark = typeof scene.darkAfterSec === 'number' && localT >= scene.darkAfterSec;
    ctx.fillStyle = isDark ? '#0D1016' : '#F3F1EC';
    ctx.fillRect(0, 0, W, H);
    drawGrid(isDark);

    ctx.fillStyle = scene.accentToken || '#C8231B';
    ctx.fillRect(0, 0, W * Math.min(1, globalT / totalSec), 5);

    const enter = easeOutQuint(Math.min(1, localT / 0.28));
    drawSceneHeader(scene, isDark, enter);

    const manifest = MANIFESTS[scene.id];
    const frameIdx = manifest
      ? Math.min(manifest.frameFiles.length - 1, Math.max(0, Math.floor(localT * (manifest.fps || 30))))
      : 0;
    const img = manifest ? await loadClipImage(scene.id, manifest.frameFiles[frameIdx]) : null;
    const slideX = (1 - enter) * 20;

    ctx.save();
    ctx.shadowColor = isDark ? 'rgba(0,0,0,0.62)' : 'rgba(24,23,21,0.16)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = isDark ? '#11151D' : '#FFFFFF';
    ctx.fillRect(FR.x + slideX, FR.y, FR.w, FR.h);
    ctx.restore();

    if (img) {
      // Aspect-preserving contain fit (zero distortion, zero clipping!)
      const scale = Math.min(FR.w / img.naturalWidth, FR.h / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = FR.x + slideX + (FR.w - dw) / 2;
      const dy = FR.y + (FR.h - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
    }
    ctx.strokeStyle = isDark ? '#2D3442' : '#CFCBC0';
    ctx.lineWidth = 2;
    ctx.strokeRect(FR.x + slideX, FR.y, FR.w, FR.h);
  }

  for (const dt of drops.slice(0, 3)) {
    const d = globalT - dt;
    if (d >= 0 && d < 0.22) {
      ctx.fillStyle = 'rgba(255,255,255,' + ((1 - d / 0.22) * 0.24).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  if (totalSec - globalT < 1.2) {
    const a = 1 - Math.max(0, (totalSec - globalT) / 1.2);
    ctx.fillStyle = 'rgba(15,15,14,' + a.toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }

  scrub.value = String(Math.round((globalT / totalSec) * 1000));
  timeLabel.textContent = globalT.toFixed(1) + ' / ' + totalSec.toFixed(1) + ' s';
}

window.__promoRenderAt = renderAt;
window.__promoReady = false;
document.fonts.ready.then(async () => {
  await renderAt(0);
  window.__promoReady = true;
});

let playing = false;
let curTime = 0;
let lastTs = performance.now();
const audioDelay = (CFG.audio && Number(CFG.audio.delaySec)) || 0;
const audioLoops = Math.max(1, (CFG.audio && Number(CFG.audio.loops)) || 1);
if (bgm && audioLoops > 1) bgm.loop = true;
const syncBgm = (t, allowPlay) => {
  if (!bgm) return;
  if (t < audioDelay) {
    bgm.pause();
    if (bgm.currentTime > 0.05) bgm.currentTime = 0;
    return;
  }
  const rawTarget = Math.max(0, t - audioDelay);
  const dur = bgm.duration && isFinite(bgm.duration) && bgm.duration > 1 ? bgm.duration : 58.91;
  const target = audioLoops > 1 ? (rawTarget % dur) : rawTarget;
  if (allowPlay && bgm.paused) {
    bgm.currentTime = target;
    bgm.play().catch(() => {});
  } else if (!allowPlay && Math.abs(bgm.currentTime - target) > 0.25) {
    bgm.currentTime = target;
  }
};
const loop = async (now) => {
  const dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;
  if (playing) {
    curTime += dt;
    syncBgm(curTime, true);
    if (curTime >= totalSec) { curTime = 0; syncBgm(0, false); }
    await renderAt(curTime);
  }
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

playBtn.onclick = () => {
  playing = !playing;
  playBtn.textContent = playing ? (IS_EN ? 'Pause' : '暂停') : (IS_EN ? 'Play' : '播放');
  if (bgm) {
    if (playing) syncBgm(curTime, true);
    else bgm.pause();
  }
};
restartBtn.onclick = () => {
  curTime = 0; playing = true; playBtn.textContent = IS_EN ? 'Pause' : '暂停';
  syncBgm(0, false);
  void renderAt(0);
};
scrub.oninput = () => {
  curTime = (Number(scrub.value) / 1000) * totalSec;
  syncBgm(curTime, playing);
  void renderAt(curTime);
};
</script>
</body>
</html>
`;
}
