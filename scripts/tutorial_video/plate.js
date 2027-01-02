/* Carbene 1.0.0 tutorial — plate renderer (1920x1080) */
(function () {
  const MEDIA = {
    workbench: { src: "/project/carbene/docs/promo/frames/01_workbench_light.png", w: 1920, h: 1080 },
    route: { src: "/project/carbene/docs/assets/screenshot-carbene-route.png", w: 2160, h: 1350 },
    quickadd: { src: "/project/carbene/docs/assets/screenshot-quick-add.png", w: 2160, h: 1350 },
    encyclopedia: { src: "/project/carbene/docs/assets/screenshot-encyclopedia.png", w: 2160, h: 1350 },
    clar: { src: "/project/carbene/docs/assets/screenshot-clar-deloc-v100.png", w: 2160, h: 1350 },
    coord: { src: "/project/carbene/docs/assets/screenshot-2d-coordination-v100.png", w: 2160, h: 1350 },
    stereo: { src: "/project/carbene/docs/assets/screenshot-stereo-3d-pi.png", w: 2160, h: 1350 },
    node2d: { src: "/project/carbene/docs/assets/screenshot-node-editor-2d.png", w: 2160, h: 1350 },
    node3d: { src: "/project/carbene/docs/assets/screenshot-node-editor-3d.png", w: 2160, h: 1350 },
    nuc_lab: { src: "/project/carbene/docs/assets/screenshot-nuclear-lab.png", w: 2160, h: 1350 },
    nuc_canvas: { src: "/project/carbene/docs/assets/screenshot-nuclear-decay-canvas.png", w: 2160, h: 1350 },
    triplet: { src: "/project/carbene/docs/assets/screenshot-triplet-atlas.png", w: 2160, h: 1350 },
    macro: { src: "/project/carbene/docs/assets/screenshot-macro-lab.png", w: 2160, h: 1350 },
    settings: { src: "/project/carbene/docs/assets/screenshot-settings.png", w: 2160, h: 1350 },
    periodic: { src: "/project/carbene/docs/assets/screenshot-periodic-table.png", w: 2160, h: 1350 },
    arch: { src: "/project/carbene/docs/assets/editions-architecture-v100.png", w: 2240, h: 1520 },
    manual: { src: "/project/carbene/docs/assets/screenshot-manual.png", w: 2160, h: 1350 },
    dark: { src: "/project/carbene/docs/promo/frames/02_dark_theme_drop.png", w: 1920, h: 1080 },
    singlecol: { src: "/project/carbene/docs/promo/frames/12_single_col_layout.png", w: 1920, h: 1080 },
    panel_reaction: { src: "/project/carbene/docs/promo/frames/02_reaction_detail_docked.png", w: 1920, h: 1080 },
    panel_ai: { src: "/project/carbene/docs/promo/frames/10_ai_task.png", w: 1920, h: 1080 },
    cover169: { src: "/project/carbene/docs/promo/carbene_cover_16x9.png", w: 1920, h: 1080 },
    cover43: { src: "/project/carbene/docs/promo/carbene_cover_4x3.png", w: 1440, h: 1080 }
  };
  const stage = document.getElementById("stage");
  let DATA = null;

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const fmt = (sec) => { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); };
  const f2 = (n) => (Math.round(n * 100) / 100);

  function cropHTML(item, opts) {
    opts = opts || {};
    const m = MEDIA[item.src];
    if (!m) return '<div style="padding:20px;font-family:monospace">MISSING MEDIA: ' + esc(item.src) + '</div>';
    const fit = item.fit || opts.fit || "contain";
    const crop = item.crop ? item.crop.join(",") : "";
    return '<div class="crop" data-key="' + esc(item.src) + '" data-crop="' + crop + '" data-fit="' + fit + '" data-focus="' + (item.focus || "") + '"><img src="' + m.src + '" alt=""></div>';
  }

  function layoutCrops(root) {
    root = root || document;
    root.querySelectorAll(".crop").forEach((el) => {
      const m = MEDIA[el.dataset.key]; const img = el.querySelector("img");
      if (!m || !img) return;
      const W = el.clientWidth || el.parentElement.clientWidth, H = el.clientHeight || el.parentElement.clientHeight;
      if (!W || !H) return;
      let cx = 0, cy = 0, cw = m.w, ch = m.h;
      if (el.dataset.crop) { const c = el.dataset.crop.split(",").map(Number); cx = c[0]; cy = c[1]; cw = c[2]; ch = c[3]; }
      const fit = el.dataset.fit || "contain";
      const s = fit === "cover" ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch);
      let fx = 0.5, fy = 0.5;
      if (el.dataset.focus) { const f = el.dataset.focus.split(",").map(Number); fx = f[0]; fy = f[1]; }
      img.style.width = (m.w * s) + "px";
      img.style.height = (m.h * s) + "px";
      img.style.left = (W * fx - (cx + cw * fx) * s) + "px";
      img.style.top = (H * fy - (cy + ch * fy) * s) + "px";
      img.style.clipPath = "inset(" + (cy * s).toFixed(2) + "px " + ((m.w - cx - cw) * s).toFixed(2) + "px " + ((m.h - cy - ch) * s).toFixed(2) + "px " + (cx * s).toFixed(2) + "px)";
    });
  }

  // ---------------- SVG visuals ----------------
  function visualSVG(type) {
    const C = "var(--cobalt)", R = "var(--red)", T = "var(--teal)", I = "var(--ink)";
    const common = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 140" fill="none"';
    if (type === "ring") {
      return '<svg ' + common + '><path d="M76 54 L128 24 L180 54 L180 112 L128 142 L76 112 Z" stroke="' + I + '" stroke-width="5" stroke-linejoin="round" transform="translate(0,-22)"/><ellipse cx="128" cy="54" rx="40" ry="26" stroke="' + C + '" stroke-width="8" transform="rotate(-8 128 54)"/><path d="M214 45 C240 35 262 35 286 48" stroke="' + C + '" stroke-width="7" stroke-linecap="round"/><circle cx="214" cy="45" r="8" fill="' + C + '"/><circle cx="286" cy="48" r="8" fill="' + C + '"/><text x="222" y="92" font-size="22" font-weight="700" fill="' + C + '" font-family="Bahnschrift, sans-serif">Newell π ring</text></svg>';
    }
    if (type === "dash") {
      return '<svg ' + common + '><path d="M28 96 L78 62 L128 96 L178 62 L228 96 L278 62" stroke="' + I + '" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><path d="M40 66 L92 34 L140 66 L190 34 L240 66 L288 34" stroke="' + T + '" stroke-width="9" stroke-dasharray="14 14" stroke-linecap="butt"/><circle cx="40" cy="66" r="8" fill="' + T + '"/><circle cx="288" cy="34" r="8" fill="' + T + '"/><text x="64" y="130" font-size="21" font-weight="700" fill="' + T + '" font-family="Bahnschrift, sans-serif">1 : 1 dashed π cylinder</text></svg>';
    }
    if (type === "radical") {
      return '<svg ' + common + '><path d="M58 78 L106 54 L154 78 L202 54 L250 78" stroke="' + I + '" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="46" cy="84" r="17" fill="' + R + '"/><circle cx="262" cy="48" r="17" fill="' + R + '"/><circle cx="46" cy="84" r="24" stroke="' + R + '" stroke-width="3" opacity=".35"/><circle cx="262" cy="48" r="24" stroke="' + R + '" stroke-width="3" opacity=".35"/><text x="78" y="130" font-size="21" font-weight="700" fill="' + R + '" font-family="Bahnschrift, sans-serif">2 × unpaired electron</text></svg>';
    }
    if (type === "cage") {
      return '<svg ' + common + '><circle cx="128" cy="70" r="48" stroke="' + I + '" stroke-width="5"/><path d="M95 46 L128 28 L161 46 L150 70 L128 92 L106 70 Z M95 46 L106 70 M161 46 L150 70 M128 92 L128 118 M95 94 L128 118 L161 94 M95 94 L106 70 M161 94 L150 70" stroke="' + I + '" stroke-width="4" stroke-linejoin="round"/><path d="M106 70 L128 92 M150 70 L161 94" stroke="' + C + '" stroke-width="7"/><text x="198" y="62" font-size="22" font-weight="700" fill="' + I + '" font-family="Bahnschrift, sans-serif">C₆₀</text><text x="198" y="90" font-size="19" font-weight="600" fill="' + I + '" font-family="Noto Sans SC, sans-serif">闭壳 · 局域 6-6 双键</text></svg>';
    }
    if (type === "surface") {
      return '<svg ' + common + '><defs><radialGradient id="sg1" cx="35%" cy="35%" r="70%"><stop offset="0" stop-color="#7FB2FF"/><stop offset=".55" stop-color="#2E6CD6"/><stop offset="1" stop-color="#0F2F6E"/></radialGradient><radialGradient id="sg2" cx="60%" cy="60%" r="55%"><stop offset="0" stop-color="#FF8A80"/><stop offset="1" stop-color="#B3261E"/></radialGradient></defs><path d="M66 78 C58 40 98 18 136 28 C166 10 206 26 216 52 C246 58 252 94 226 108 C202 130 166 120 140 124 C100 132 66 110 66 78 Z" fill="url(#sg1)" opacity=".92"/><circle cx="204" cy="86" r="28" fill="url(#sg2)" opacity=".82"/><circle cx="112" cy="68" r="9" fill="#fff" opacity=".65"/><circle cx="150" cy="88" r="6" fill="#fff" opacity=".5"/><text x="272" y="78" font-size="20" font-weight="700" fill="' + C + '" font-family="Bahnschrift, sans-serif">ESP</text></svg>';
    }
    if (type === "orbital") {
      return '<svg ' + common + '><path d="M128 70 C88 18 38 30 34 70 C38 110 88 122 128 70 Z" fill="' + C + '" opacity=".88"/><path d="M128 70 C168 18 218 30 222 70 C218 110 168 122 128 70 Z" fill="' + R + '" opacity=".86"/><line x1="128" y1="22" x2="128" y2="118" stroke="' + I + '" stroke-width="4" stroke-dasharray="5 6"/><circle cx="128" cy="70" r="9" fill="' + I + '"/><text x="246" y="64" font-size="21" font-weight="700" fill="' + I + '" font-family="Bahnschrift, sans-serif">HOMO</text><text x="246" y="90" font-size="21" font-weight="700" fill="' + I + '" font-family="Bahnschrift, sans-serif">LUMO</text></svg>';
    }
    if (type === "energy") {
      return '<svg ' + common + '><path d="M28 110 L28 24 M28 110 L300 110" stroke="' + I + '" stroke-width="4" stroke-linecap="round"/><path d="M36 92 C58 92 62 44 86 44 C104 44 108 76 126 76 C146 76 152 34 176 34 C196 34 200 68 218 68 C240 68 248 48 286 48" stroke="' + R + '" stroke-width="7" stroke-linecap="round"/><circle cx="86" cy="44" r="8" fill="' + R + '"/><circle cx="176" cy="34" r="8" fill="' + R + '"/><text x="196" y="96" font-size="19" font-weight="600" fill="' + I + '" font-family="Noto Sans SC, sans-serif">构象 → 能量</text></svg>';
    }
    if (type === "screen") {
      return '<svg ' + common + '><rect x="48" y="22" width="200" height="104" rx="10" stroke="' + I + '" stroke-width="5" fill="none"/><path d="M96 126 L96 88 L132 58 L168 88 L168 126 M96 88 L168 88 M132 58 L132 88" stroke="' + I + '" stroke-width="5" stroke-linejoin="round"/><circle cx="132" cy="94" r="27" stroke="' + C + '" stroke-width="7"/><text x="266" y="84" font-size="20" font-weight="700" fill="' + C + '" font-family="Bahnschrift, sans-serif">2D ↔ 3D</text></svg>';
    }
    return "";
  }

  // ---------------- generic cards ----------------
  function renderCard(c) {
    const tone = c.tone ? " tone-" + c.tone : "";
    if (!c.type && c.kind === "concept") {
      return '<div class="card concept' + tone + '"><div class="chead"><div class="ctitle">' + c.title + '</div>' + (c.badge ? '<span class="cbadge">' + c.badge + '</span>' : '') + '</div><div class="cbody">' + c.body + '</div></div>';
    }
    if (c.type === "bullets") return '<div class="card bullets' + tone + '"><div class="card-title">' + esc(c.title || "") + '</div><ul>' + (c.items || []).map((x) => '<li>' + x + '</li>').join("") + '</ul></div>';
    if (c.type === "stats") return '<div class="card stats' + tone + '"><div class="statgrid">' + (c.items || []).map((x, i) => { const v = String(x.value); const txt = (v.length > 7) || (/[\u3400-\u9fff]/.test(v) && v.length > 3); return '<div class="stat"><div class="v ' + (txt ? "txt " : "") + ["cobalt", "red", "teal"][i % 3] + '">' + v + '</div><div class="l">' + x.label + '</div></div>'; }).join("") + '</div></div>';
    if (c.type === "steps") return '<div class="card steps' + tone + '"><div class="card-title">' + esc(c.title || "") + '</div><ol>' + (c.items || []).map((x) => '<li>' + x.replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, "") + '</li>').join("") + '</ol></div>';
    if (c.type === "tip") return '<div class="card tip' + tone + '"><div class="tt">' + esc(c.title || "提示") + '</div><div class="tb">' + c.body + '</div></div>';
    if (c.type === "code") return '<div class="card code' + tone + '"><div class="card-title">' + esc(c.title || "") + '</div><div class="code-rows">' + (c.rows || []).map(([a, b]) => '<div class="code-row"><span class="nm">' + esc(a) + '</span><code>' + esc(b) + '</code></div>').join("") + '</div></div>';
    if (c.type === "pills") return '<div class="card' + tone + '"><div class="card-title">' + esc(c.title || "") + '</div><div class="pillrow">' + (c.items || []).map((x) => '<span class="pill soft">' + x + '</span>').join("") + '</div></div>';
    if (c.type === "keycaps") {
      let rows = c.rows || [];
      if (c.keys) rows = c.keys.map((k) => [k, ""]);
      return '<div class="card keycaps' + tone + '"><div class="card-title">' + esc(c.title || "快捷键") + '</div>' + (c.keys ? '<div class="kchips">' + c.keys.map((k) => '<span class="keycap">' + esc(k) + '</span>').join("") + '</div>' : '<div class="rows">' + rows.map(([k, d]) => '<div class="krow"><span class="keys">' + String(k).split(" / ").map((part, i, arr) => (i ? '<span style="color:#9A958C;font-weight:700">/</span>' : "") + '<span class="keycap">' + esc(part) + '</span>').join("") + '</span>' + (d ? '<span>' + d + '</span>' : "") + '</div>').join("") + '</div>') + '</div>';
    }
    return "";
  }

  function mediaCard(item, opts) {
    opts = opts || {};
    const tone = item.tone || opts.tone || "";
    const label = item.label || opts.label || "";
    const caption = item.caption || opts.caption || "";
    return '<div class="media-card ' + tone + '"><div class="media-head"><span class="dot"></span>' + (label ? '<span class="mlabel">' + label + '</span>' : "") + (caption ? '<span class="mcaption">' + caption + '</span>' : "") + '</div><div class="media-tray ' + (opts.tray || "") + '">' + cropHTML(item, { fit: item.fit || opts.fit || "contain" }) + '</div></div>';
  }

  function footCard(c, i) {
    return '<div class="footcard"><div class="idx">' + String(i + 1).padStart(2, "0") + '</div><div class="fcol"><div class="ft">' + c.label + '</div>' + (c.sub ? '<div class="fs">' + c.sub + '</div>' : "") + '</div></div>';
  }

  // ---------------- variant bodies ----------------
  const B = {};
  B.screen = (s) => '<div class="body screen"><div class="main">' + mediaCard(s.media[0], { fit: s.mediaFit || "contain" }) + '</div><div class="side">' + (s.cards || []).map(renderCard).join("") + '</div></div>';
  B.full = (s) => '<div class="body full">' + mediaCard(s.media[0], { fit: s.mediaFit || "contain" }) + ((s.cards && s.cards.length) ? '<div class="footrow">' + s.cards.map(footCard).join("") + '</div>' : "") + '</div>';
  B.split = (s) => '<div class="body split"><div class="split-top">' + s.media.slice(0, 2).map((m) => mediaCard(m, { fit: m.fit || "contain" })).join("") + '</div>' + ((s.cards && s.cards.length) ? '<div class="split-bottom">' + s.cards.map(renderCard).join("") + '</div>' : "") + '</div>';
  B.diagram = (s) => {
    const cards = s.cards || []; const n = cards.length; const cols = n === 5 ? 5 : n === 4 ? 4 : n === 2 ? 2 : 3;
    return '<div class="body diagram cols-' + cols + '">' + cards.map((c, i) => '<div class="dcard tone-' + (c.tone || "ink") + '">' + (c.visual ? '<div class="dvis">' + visualSVG(c.visual) + '</div>' : "") + '<div class="dhead"><div class="dtitle">' + c.title + '</div>' + (c.badge ? '<div class="dbadge">' + c.badge + '</div>' : "") + '</div><div class="dbody">' + c.body + '</div><div class="dnum">' + String(i + 1).padStart(2, "0") + '</div></div>').join("") + '</div>';
  };
  B.zoom = (s) => {
    const z = s.zoom;
    return '<div class="body zoom"><div class="main">' + mediaCard(s.media[0], { fit: s.media[0].fit || "contain" }) + '</div><div class="side"><div class="loupe-card"><div class="loupe">' + cropHTML({ src: z.src, crop: z.crop, fit: "cover" }) + '</div><div class="loupe-text"><div class="lk">ZOOM LOUPE · 局部放大</div><div class="lt">' + z.title + '</div><div class="lc">' + z.caption + '</div></div></div>' + (s.cards || []).map(renderCard).join("") + '</div></div>';
  };
  B.layout_map = (s) => {
    const m = s.media[0];
    const pins = [[50, 3.0, "red"], [43, 47, "cobalt"], [83.5, 17, "teal"], [89, 65, "red"], [30, 82, "ink"]];
    return '<div class="body layout_map"><div class="lmap-main">' + cropHTML(m, { fit: "contain" }) + pins.map((p, i) => '<div class="lmap-pin ' + (p[2] === "red" ? "" : p[2]) + '" style="left:' + p[0] + '%;top:' + p[1] + '%">' + (i + 1) + '</div>').join("") + '</div><div class="lmap-legend">' +
      [["顶部命令栏", "新建 / 打开 / 保存 / 导出 · 搜索 · 设置 / 组件 / 工具箱 / 控制台"], ["中央无限画布", "节点卡片、反应箭头、弯箭头与注释；滚轮缩放、框选、吸附"], ["右侧多功能检查器", "视图 / 反应 / 物化 / 立体 / 波谱 / 模板 六个页签"], ["3D 视口", "构象、表面、轨道；与二维编辑实时联动"], ["底部工具条与状态栏", "选择 / 拖动 / 移动 / 撤销 / 缩放；分子式、分子量、守恒状态"]].map(([t, d], i) => '<div class="lg"><div class="n">' + (i + 1) + '</div><div><div class="lt">' + t + '</div><div class="ld">' + d + '</div></div></div>').join("") + '</div></div>';
  };
  function arcStdSVG() {
    const pk = [66.64, 139.28, 211.92]; const vx = [30.27, 102.91, 175.55, 248.19];
    const yP = 22, yV = 43, R = 42, r = 28, dy = 14, dx = 24.25, yE = 50; // arc endpoints y = center(64) - 14
    let chain = 'M ' + vx[0] + ' ' + yV;
    for (let i = 0; i < pk.length; i++) chain += ' L ' + pk[i] + ' ' + yP + ' L ' + vx[i + 1] + ' ' + yV;
    let arcs = '', conns = '', labels = '';
    for (let i = 0; i < pk.length; i++) {
      arcs += '<path d="M ' + (pk[i] - dx) + ' ' + yE + ' A ' + r + ' ' + r + ' 0 0 0 ' + (pk[i] + dx) + ' ' + yE + '" fill="none" stroke="#C8231B" stroke-width="3.6" stroke-linecap="round"/>';
      arcs += '<circle cx="' + (pk[i] - dx) + '" cy="' + yE + '" r="3.2" fill="#C8231B"/><circle cx="' + (pk[i] + dx) + '" cy="' + yE + '" r="3.2" fill="#C8231B"/>';
    }
    for (let i = 0; i < pk.length - 1; i++) {
      const x1 = pk[i] + dx, x2 = pk[i + 1] - dx;
      conns += '<line x1="' + x1 + '" y1="' + yE + '" x2="' + x2 + '" y2="' + yE + '" stroke="#1446A0" stroke-width="4.2" stroke-linecap="round"/><circle cx="' + (pk[i + 1] - dx) + '" cy="' + yE + '" r="3.2" fill="#C8231B"/>';
    }
    labels += '<text x="' + pk[0] + '" y="84" text-anchor="middle" font-size="10.5" font-weight="800" fill="#C8231B" font-family="Noto Sans SC, sans-serif">完整 120° 弧</text>';
    labels += '<text x="' + ((pk[0] + dx + pk[1] - dx) / 2) + '" y="112" text-anchor="middle" font-size="10" font-weight="700" fill="#1446A0" font-family="Noto Sans SC, sans-serif">相邻弧端点 · 单条直线直连</text>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 330 122">' +
      '<path d="' + chain + '" fill="none" stroke="#1B1A18" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/>' + arcs + conns + labels + '</svg>';
  }
  B.formula_flow = (s) => {
    return '<div class="body formula_flow"><div class="main">' + mediaCard(s.media[0], { fit: "contain" }) + '</div><div class="fflow">' +
      '<div class="finput"><div class="lab">INPUT · 结构简式（Unicode 上下标 + 端基电荷）</div><div class="val">CH₂CH=CHCH=CHCH=CH₂⁺</div></div>' +
      '<div class="fstep"><div class="fn">1</div><div><div class="ft">补齐隐式氢 · 判端基与整体电荷</div><div class="fs">Unicode 上下标、端基电荷、整体电荷统一解析</div></div></div>' +
      '<div class="fstep"><div class="fn">2</div><div><div class="ft">价态守恒检查</div><div class="fs">逐原子核对价态；书写有歧义时给出提示，不悄悄猜结构</div></div><span class="fcode">价态守恒 ✓</span></div>' +
      '<div class="fstep"><div class="fn">3</div><div><div class="ft">翻译为标准 SMILES</div><div class="fs">可核对、可修改、可继续编辑</div></div><span class="fcode">[CH2+]C=CC=CC=C</span></div>' +
      '<div class="fstep"><div class="fn">4</div><div><div class="ft">生成二维结构与三维模型</div><div class="fs">庚三烯基阳离子 · 正电荷离域在 4 个位置（¼+）· 7C–6π 开放锯齿链</div></div><span class="fcode">2D + 3D</span></div>' +
      '<div class="arcstd"><div class="asleft"><div class="ask">开放锯齿链离域弧 · 新标准</div>' + arcStdSVG() + '</div><div class="asright">' +
      '<div class="asformula">R = L / (2cos(α/2)) &nbsp;·&nbsp; a = R sin(α/2) &nbsp;·&nbsp; r = a − 0.2L̄</div>' +
      '<div class="asrows"><span><b>凹拐点</b>补成完整等边多边形 → 取内切圆半径 r</span><span><b>完整圆弧</b>覆盖相邻两键：120° 锯齿 = 完整 120° 弧（不是 60° 残弧）</span><span><b>直线直连</b>相邻弧端点用单条直线段连接，越过中间凸顶点；<em>零延长切线 · 零外绕弧 · 零多余折点</em></span></div>' +
      '</div></div>' +
      '<div class="fnote"><span class="pill red">新标准已重做</span><span class="pill soft">严格解析 · 不误召无关库物质</span><span class="pill soft">再试：CH₃COO⁻</span><span class="pill soft">CH₂=CH-CH₂⁺</span></div>' +
      '</div></div>';
  };
  B.solvent_gate = (s) => {
    return '<div class="body solvent_gate"><div class="main">' + mediaCard(s.media[0], { fit: "cover", tone: "tone-red" }) + '</div><div class="gate">' +
      '<div class="gate-top"><div class="gate-box react"><div class="gk">底物 + 氧化剂</div><div class="gv">三环庚烷 + O₂</div><div class="gs">烃类 / 气-液或气相本体氧化体系</div></div><div class="gate-arrow">→</div><div class="gate-box gate-mid"><div class="gk">多相态硬门控</div><div class="gv">先判定 · 再打分</div></div><div class="gate-arrow">→</div><div class="gate-box react"><div class="gk">最终推荐</div><div class="gv">neat · 无溶剂</div><div class="gs">气-液 / 气相本体</div></div></div>' +
      '<div class="gate-mid-row"><div class="gate-ban"><div class="bt"><span class="x">×</span>硬性禁用 · 易燃 / 氧化冲突</div><div class="banlist">' + ["甲苯", "THF 四氢呋喃", "甲醇", "乙醇", "醚类", "DMSO", "DMF"].map((x) => '<span class="ban">' + x + '</span>').join("") + '</div><div class="gs" style="font-size:17px;color:#7A1F19;font-weight:600;line-height:1.4">不是给个警告让你自己选：这些选项直接从推荐列表里拿掉。</div><div class="banwhy"><div class="why"><b>易燃</b><span>甲苯、THF、醇类闪点低，蒸气与 O₂ 易形成爆炸性混合物</span></div><div class="why"><b>氧化冲突</b><span>强氧化性体系与醚 / 醇 / 芳烃共存，可能剧烈氧化放热</span></div></div></div>' +
      '<div class="gate-ok"><div class="ot">RECOMMENDED · 唯一推荐</div><div class="ov">无溶剂（neat）</div><div class="os">气-液 / 气相本体反应，无需任何液相溶剂；<br>避免易燃溶剂与 O₂ 形成爆炸性混合物。</div><div class="oklist"><span>无液相溶剂</span><span>气-液 / 气相本体</span><span>只推荐唯一安全选项</span></div></div></div>' +
      '<div class="gate-stages"><div class="stagechip"><div class="sn">STAGE 01</div><div class="st">多相态识别</div><div class="sd">气-液 / 气相 / 固相先判断</div></div><div class="stagechip"><div class="sn">STAGE 02</div><div class="st">反应性排除</div><div class="sd">强氧化剂 × 醚 / 醇 / 芳烃</div></div><div class="stagechip"><div class="sn">STAGE 03</div><div class="st">物理过滤</div><div class="sd">Tb(P) 与紫外截止波长</div></div><div class="stagechip"><div class="sn">STAGE 04</div><div class="st">共溶 + 机理评分</div><div class="sd">多反应物共溶与机理匹配</div></div></div>' +
      '<div class="gate-note"><b>判定依据</b> 含 O₂ + 有机底物，且无离子盐 / 强酸 / 水相 → 命中硬门控；烃类燃烧或本体氧化直接走无溶剂。</div>' +
      '</div></div>';
  };
  B.decay_board = (s) => {
    const rows = [
      { cls: "", nuc: "¹⁹²Ir", arrow: "→", prods: [["¹⁹²Pt", ""], ["+ e⁻", "e"], ["+ ν̄ₑ", "n"], ["+ γ", "g"]], tags: ["t½ 73.8 d", "β⁻ / γ 衰变", "工业探伤", "近距离放疗"], extra: "Q = +1.460 MeV" },
      { cls: "r2", nuc: "⁶⁰Co", arrow: "→", prods: [["⁶⁰Ni", ""], ["+ e⁻", "e"], ["+ ν̄ₑ", "n"], ["+ 2γ", "g"]], tags: ["β⁻ / 2γ 衰变", "γ 刀", "辐照源"], extra: "Eγ = 1.173 + 1.332 MeV" },
      { cls: "r3", nuc: "⁹⁹ᵐTc", arrow: "→", prods: [["⁹⁹Tc", ""], ["+ γ", "g"]], tags: ["IT 同质异能跃迁", "t½ 6.01 h", "SPECT 显像"], extra: "Eγ ≈ 140.5 keV" }
    ];
    return '<div class="body decay_board"><div class="decay-list"><div class="decay-head">三个必会核素 <span class="pill red">γ 光子 = 独立产物节点</span></div>' +
      rows.map((r) => '<div class="decay-row ' + r.cls + '"><div class="decay-eq"><span class="nuclide">' + r.nuc + '</span><span class="arrow">' + r.arrow + '</span>' + r.prods.map(([t, k]) => '<span class="' + (k ? "part " + k : "nuclide") + '">' + t + '</span>').join("") + '</div><div class="decay-meta">' + r.tags.map((t) => '<span class="pill soft">' + t + '</span>').join("") + '<span class="tag">' + r.extra + '</span></div></div>').join("") +
      '<div class="decay-foot"><b>为什么单列？</b> 光子带走能量与动量，参与 Q 值与后续剂量估算；作为产物节点才能进入守恒和后续计算。</div></div>' +
      '<div class="main">' + mediaCard(s.media[0], { fit: "cover" }) + '</div></div>';
  };
  B.particles = (s) => {
    const balls = [
      ["e", "e⁻", "电子 electron", "带负电 · 静质量 ≈ 0.00055 u", "e⁻"],
      ["g", "γ", "伽马光子 gamma photon", "电中性 · 静质量 0 · 无静止质量", "γ"],
      ["n", "ν̄ₑ", "反电子中微子 electron antineutrino", "电中性 · 静质量 ≈ 0", "ν̄ₑ"]
    ];
    return '<div class="body particles"><div class="pt-top"><div class="pt-left">' + mediaCard(s.media[0], { fit: "contain" }) + '</div>' +
      '<div class="pt-right"><div class="pt-head"><span class="tag">3D 专属渲染 · 示意</span>单粒子球体 · 居中无遮挡 · 零多余氢原子</div><div class="pt-balls">' +
      balls.map(([cls, b, n, meta, sym]) => '<div class="pball ' + cls + '"><div class="sph">' + sym + '</div><b>' + b + '</b><span>' + n + '</span><i>' + meta + '</i></div>').join("") +
      '</div><div class="ptnote"><span class="pill">只渲染当前选中的粒子</span><span class="pill">左下角：符号 · 中英文名 · 静质量</span><span class="pill">3D 模型随粒子类型切换</span></div></div></div>' +
      '<div class="pt-bottom">' + (s.cards || []).map(renderCard).join("") + '</div></div>';
  };
  B.pi_compare = (s) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 420" preserveAspectRatio="xMidYMid meet">' +
      '<defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2E6CD6"/><stop offset="1" stop-color="#0F2F6E"/></linearGradient></defs>' +
      '<g transform="translate(400 200)">' +
      '<path d="M-150 -86 L0 -172 L150 -86 L150 86 L0 172 L-150 86 Z" fill="#FFFDF9" stroke="#1B1A18" stroke-width="9" stroke-linejoin="round"/>' +
      '<path d="M-128 -62 L-128 62 M128 -62 L128 62 M-64 -134 L64 -134" stroke="#1B1A18" stroke-width="9" stroke-linecap="round"/>' +
      '<path d="M0 -100 L64 -136 M0 100 L-64 136 M-110 -30 L-110 -92" stroke="#1446A0" stroke-width="9" stroke-linecap="round" opacity=".85"/>' +
      '<g fill="#fff" stroke="#1B1A18" stroke-width="5"><circle cx="-150" cy="-86" r="20"/><circle cx="0" cy="-172" r="20"/><circle cx="150" cy="-86" r="20"/><circle cx="150" cy="86" r="20"/><circle cx="0" cy="172" r="20"/><circle cx="-150" cy="86" r="20"/></g>' +
      '<text x="-190" y="-30" font-size="28" font-weight="800" fill="#6E6A61" font-family="Noto Sans SC, sans-serif">1.39 Å</text>' +
      '<text x="90" y="-180" font-size="28" font-weight="800" fill="#1446A0" font-family="Noto Sans SC, sans-serif">1.34 Å</text>' +
      '<text x="-190" y="110" font-size="22" font-weight="700" fill="#C8231B" font-family="Noto Sans SC, sans-serif">单双键交替</text>' +
      '</g><text x="400" y="404" text-anchor="middle" font-size="24" font-weight="700" fill="#393630" font-family="Noto Sans SC, sans-serif">三维里仍然一长一短，像被折弯的平面图</text></svg>';
    const media = mediaCard(s.media[0], { fit: "cover", tone: "tone-red" });
    return '<div class="body pi_compare"><div class="pi-panels">' +
      '<div class="pi-panel before"><div class="pi-head"><span class="tag">BEFORE</span>关闭大 π 键显示 · Kekulé 单双键交替</div><div class="pi-body">' + svg + '</div></div>' +
      '<div class="pi-arrow">→</div>' +
      '<div class="pi-panel after">' + mediaCard(Object.assign({}, s.media[0], { label: 'AFTER · 开启 Π：环平面内的芳香圆环' }), { fit: 'cover', tone: 'red' }) + '</div></div>' +
      '<div class="pi-bottom">' + (s.cards || []).map(renderCard).join("") + '</div></div>';
  };
  B.export_cards = (s) => {
    const exps = [
      { cls: "cobalt", k: "VECTOR · 出版级", t: "SVG", b: "符合 ACS / RSC / Nature / Angewandte 等期刊风格，无损缩放，可进 Illustrator / Typst / LaTeX / Word。", chips: ["ACS", "RSC", "Nature", "Angewandte"] },
      { cls: "red", k: "RASTER · 位图", t: "高分辨率 PNG", b: "高 DPI 位图与透明背景 PNG；也可以直接复制成图片，放进 PPT、Word 或讲义。", chips: ["高 DPI", "透明背景", "复制图片"] },
      { cls: "teal", k: "DATA · 结构数据", t: "SDF / MOL / SMILES", b: "结构数据交给软件读：SDF / MOL、SMILES、CDXML；批量筛选表可以导出 SDF。", chips: ["SDF", "MOL", "SMILES", "CDXML"] },
      { cls: "gold", k: "PROJECT · 项目快照", t: "整张画布 .r2c", b: "反应、条件、注释、三维构象一起保存；下次打开继续编辑，或发给合作者接着做。", chips: [".r2c", "整张画布", "可继续编辑"] }
    ];
    return '<div class="body export_cards"><div class="main">' + mediaCard(s.media[0], { fit: "contain" }) + '</div><div class="exp-grid">' + exps.map((e) => '<div class="exp ' + e.cls + '"><div class="ek">' + e.k + '</div><div class="et">' + e.t + '</div><div class="eb">' + e.b + '</div><div class="echips">' + e.chips.map((c) => '<span class="echip">' + c + '</span>').join("") + '</div></div>').join("") + '</div></div>';
  };
  B.pain = (s) => {
    const cols = [
      { title: "画结构式", src: "node2d", crop: [560, 395, 600, 540], foot: "换一个软件，重新适应工具栏和快捷键" },
      { title: "看 3D 构象", src: "stereo", crop: [1680, 500, 390, 600], foot: "结构文件导出、导入，构象和标注经常对不上" },
      { title: "查性质 / 推反应", src: "encyclopedia", crop: [1220, 250, 640, 880], foot: "再开网页、再查数据库，数据留在别人的服务器" }
    ];
    return '<div class="body pain"><div class="pain-grid">' + cols.map((c, i) => '<div class="pain-col"><div class="phead"><span class="num">0' + (i + 1) + '</span>' + c.title + '<span class="x">×</span></div><div class="ptray">' + cropHTML({ src: c.src, crop: c.crop, fit: "cover" }) + '</div><div class="pfoot">' + c.foot + '</div></div>').join("") + '</div>' +
      '<div class="pain-bottom"><div class="pbmark"><i></i></div><div><div class="pbt">Carbene 1.0.0：把这些窗口，收进同一个本地工作台</div><div class="pbs">绘图、三维、性质、反应、谱图、离线库与核化学，共享同一套分子数据</div></div><div class="pbarrow">' + ["2D / 3D", "56.7 万离线库", "反应推演", "立体化学", "核化学", "出版导出"].map((x) => '<span class="pill">' + x + '</span>').join("") + '</div></div></div>';
  };
  B.features = () => {
    const feats = [
      { i: "01 / LOCAL", t: "纯本地 · 零延迟", sub: "LOCAL-FIRST", b: "桌面端把项目、配置和 56.7 万条离线物质库放在本机，不绑定云账号；断网也能检索、绘图、推演。", list: ["本地 SQLite 离线库，毫秒级返回", "项目文件与数据留在自己的电脑", "Web 端免安装，随时试玩"] },
      { i: "02 / ENGINE", t: "算法驱动的出版级引擎", sub: "PUBLICATION-GRADE GRAPHICS", b: "从无 Halo 交叉断口、统一线宽，到 Clar 六隅体与开壳自由基，每个图形都由规则算出，而不是手动修图。", list: ["无 Halo 精确断口 · 统一线宽", "Clar 六隅体 / 3D 离域大 π 键", "R/S · E/Z · P/M 全维立体标注"] },
      { i: "03 / WORKFLOW", t: "跨维度化学工作流", sub: "2D + 3D + REACTION + NUCLEAR", b: "二维、三维、反应推演与核化学共享同一份分子数据；改一个原子，构象、离域图形、反应与核素标记一起更新。", list: ["2D ↔ 3D 实时联动", "规则 + 模型交叉校验的反应推演", "完整衰变链与亚原子粒子 3D"] }
    ];
    return '<div class="body features">' + feats.map((f) => '<div class="feat"><div class="fi">' + f.i + '</div><div class="ft">' + f.t + '</div><div class="fsub">' + f.sub + '</div><div class="fb">' + f.b + '</div><div class="flist">' + f.list.map((x) => '<span>' + x + '</span>').join("") + '</div></div>').join("") + '</div>';
  };
  B.roadmap = () => {
    const roads = [
      ["01", "界面布局 · 无限画布 · 快捷键", "02:30", false], ["02", "极速输入 · 56.7 万离线库", "06:00", false], ["03", "2D 出版级绘图细节", "11:00", false],
      ["04", "芳香性与大 π 键引擎", "16:30", true], ["05", "全维立体化学 R/S · E/Z · P/M", "23:00", false], ["06", "3D 查看器与 3D 节点建模", "28:30", false],
      ["07", "反应推演 · 多相态溶剂安全", "33:00", false], ["08", "核化学实验室 · 衰变链", "38:00", false], ["09", "出版导出 · 主题定制 · 总结", "42:30", false]
    ];
    return '<div class="body roadmap"><div class="road-grid">' + roads.map(([n, t, ts, hot]) => '<div class="road' + (hot ? " hot" : "") + '"><div class="rn">CH.' + n + '</div><div class="rt">' + t + '</div><div class="rs">' + ts + '</div></div>').join("") + '</div>' +
      '<div class="road-side"><div class="card"><div class="card-title">观看指南</div><ul style="list-style:none;display:flex;flex-direction:column;gap:12px">' +
      [["按章节跳转", "B 站简介 / 置顶评论含时间戳；每个大章节开头都有章节卡片。"], ["先看再动手", "第一遍建议 1.25× 连续看；第二遍打开 carbene.pages.dev 跟着做。"], ["每章一个抓手", "输入 → 绘图 → 芳香性 → 立体 → 3D → 反应 → 核化学 → 导出。"], ["随时暂停", "视频里出现的所有开关、快捷键和路径，都可以在 Web 端找到。"]].map(([t, d]) => '<li style="display:flex;gap:10px"><span style="width:9px;height:9px;background:var(--red);flex:0 0 9px;margin-top:8px"></span><div><b style="font-size:19px">' + t + '</b><div style="font-size:17px;color:var(--muted);line-height:1.4;font-weight:500">' + d + '</div></div></li>').join("") + '</ul></div>' +
      '<div class="card"><div class="card-title">相关链接</div><div class="links"><div class="linkrow"><span class="lk">WEB DEMO</span><span class="lv">carbene.pages.dev</span></div><div class="linkrow"><span class="lk">GITHUB</span><span class="lv">github.com/Moscenk/Carbene</span></div><div class="linkrow"><span class="lk">LICENSE</span><span class="lv">AGPL-3.0 · 开源免费</span></div></div></div></div></div>';
  };
  B.outro = () => {
    return '<div class="body outro"><div class="outro-panel"><div class="outro-left"><div class="ok">OPEN SOURCE · LOCAL-FIRST · AGPL-3.0</div><div class="ob">Carbene <em>1.0.0</em></div><div class="os">把整座化学实验室，装进一个本地窗口。<br>从第一张结构式，到第一条完整衰变链。</div><div class="otags"><span class="pill">2D / 3D</span><span class="pill">Clar 芳香性</span><span class="pill">全维立体化学</span><span class="pill">反应推演</span><span class="pill">56.7 万离线库</span><span class="pill">核化学实验室</span></div></div><div class="outro-right"><div class="outro-link"><span class="ol1">GITHUB</span><span class="ol2">github.com/Moscenk/Carbene</span></div><div class="outro-link"><span class="ol1">WEB DEMO</span><span class="ol2">carbene.pages.dev</span></div><div class="outro-cta"><div class="cta">★ Star</div><div class="cta">提 Issue</div><div class="cta">参与贡献</div></div><div style="font-size:19px;color:#CFCBC2;line-height:1.5;margin-top:4px">AGPL-3.0 开源 · Windows / 便携包 / Web / Android<br>在 GitHub Releases 下载最新版</div></div></div>' +
      '<div class="outro-strip"><span class="pill">01 界面 · 无限画布</span><span class="pill">02 极速输入 · 离线库</span><span class="pill">03 2D 出版级绘图</span><span class="pill">04 芳香性与大 π 键</span><span class="pill">05 全维立体化学</span><span class="pill">06 3D 查看与建模</span><span class="pill">07 反应与溶剂安全</span><span class="pill">08 核化学实验室</span><span class="pill">09 出版导出与工作流</span></div></div>';
  };
  B.cip = (s) => {
    const focus = s.focus || "RS";
    const tabs = [["RS", "R / S & r / s"], ["EZ", "E / Z"], ["PM", "P / M"]];
    let svg = "";
    if (focus === "RS") svg = cipRS(); else if (focus === "EZ") svg = cipEZ(); else svg = cipPM();
    const foot = { RS: ["翻实楔 ↔ 虚楔", "R ↔ S 实时重算", "伪手性中心：小写 r / s"], EZ: ["逐个双键判断", "同侧 = Z", "异侧 = E"], PM: ["P = 右手螺旋", "M = 左手螺旋", "锚定在空腔中心"] }[focus];
    return '<div class="body cip"><div class="cip-board"><div class="cip-tabs">' + tabs.map(([k, l]) => '<span class="cip-tab ' + (k === focus ? "on" : "dim") + '">' + l + '</span>').join("") + '</div><div class="cip-view">' + svg + '</div><div class="cip-foot">' + foot.map((x, i) => '<span class="pill ' + (i === 0 ? "red" : i === 1 ? "cobalt" : "soft") + '">' + x + '</span>').join("") + '</div></div><div class="cip-side">' + mediaCard(s.media[0], { fit: s.media[0].fit || "contain" }) + (s.cards || []).map(renderCard).join("") + '</div></div>';
  };

  // ---------------- CIP SVGs ----------------
  function cipRS() {
    const C = "var(--cobalt)", R = "var(--red)", T = "var(--teal)", I = "var(--ink)", M = "var(--muted)";
    const f = 'font-family="Noto Sans SC, sans-serif"';
    const fb = 'font-family="Bahnschrift, sans-serif"';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 450">' +
      // central carbon
      '<circle cx="280" cy="225" r="34" fill="#fff" stroke="' + I + '" stroke-width="5"/><text x="280" y="234" text-anchor="middle" font-size="26" font-weight="800" fill="' + I + '" ' + fb + '>C*</text>' +
      // 1: wedge to top-right (COOH)
      '<polygon points="299,205 322,190 365,142 345,170 316,212" fill="' + I + '"/><line x1="308" y1="204" x2="366" y2="144" stroke="' + I + '" stroke-width="7"/>' +
      '<circle cx="385" cy="122" r="27" fill="' + R + '"/><text x="385" y="131" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" ' + fb + '>1</text><text x="422" y="128" font-size="23" font-weight="800" fill="' + I + '" ' + f + '>COOH</text><text x="422" y="153" font-size="17" font-weight="600" fill="' + M + '" ' + f + '>最高优先级</text>' +
      // 2: plain to bottom-right (Ar)
      '<line x1="308" y1="246" x2="392" y2="330" stroke="' + I + '" stroke-width="7"/><circle cx="412" cy="350" r="27" fill="' + C + '"/><text x="412" y="359" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" ' + fb + '>2</text><text x="449" y="352" font-size="23" font-weight="800" fill="' + I + '" ' + f + '>Ar</text><text x="449" y="377" font-size="17" font-weight="600" fill="' + M + '" ' + f + '>芳基</text>' +
      // 3: plain to left-bottom (CH3)
      '<line x1="250" y1="242" x2="162" y2="322" stroke="' + I + '" stroke-width="7"/><circle cx="140" cy="342" r="27" fill="' + T + '"/><text x="140" y="351" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" ' + fb + '>3</text><text x="58" y="395" font-size="23" font-weight="800" fill="' + I + '" ' + f + '>CH₃</text>' +
      // 4: hashed wedge to top-left (H)
      '<line x1="266" y1="197" x2="168" y2="128" stroke="' + I + '" stroke-width="4" stroke-dasharray="3 10" stroke-linecap="round"/><line x1="259" y1="208" x2="180" y2="148" stroke="' + I + '" stroke-width="4" stroke-dasharray="3 10" stroke-linecap="round"/>' +
      '<circle cx="146" cy="110" r="27" fill="#8A857C"/><text x="146" y="119" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" ' + fb + '>4</text><text x="66" y="94" font-size="23" font-weight="800" fill="' + I + '" ' + f + '>H</text><text x="42" y="120" font-size="17" font-weight="600" fill="' + M + '" ' + f + '>朝后</text>' +
      // curved arrow 1 -> 2 -> 3
      '<path d="M432 178 C505 236 478 330 414 356" fill="none" stroke="' + R + '" stroke-width="7" stroke-linecap="round"/><path d="M414 356 l26 -8 l-17 -20 z" fill="' + R + '"/>' +
      '<path d="M340 384 C270 405 190 392 150 366" fill="none" stroke="' + R + '" stroke-width="7" stroke-linecap="round"/><path d="M150 366 l28 2 l-10 24 z" fill="' + R + '"/>' +
      '<text x="500" y="286" font-size="22" font-weight="800" fill="' + R + '" ' + f + '>顺时针</text>' +
      // right panel
      '<line x1="620" y1="34" x2="620" y2="416" stroke="var(--line)" stroke-width="2"/>' +
      '<text x="654" y="76" font-size="22" font-weight="800" fill="' + M + '" ' + f + '>4 号基团朝后时</text>' +
      '<rect x="654" y="96" width="192" height="130" rx="14" fill="#FCEBE9" stroke="' + R + '" stroke-width="2"/><text x="750" y="174" text-anchor="middle" font-size="62" font-weight="900" fill="' + R + '" ' + fb + '>R</text><text x="750" y="206" text-anchor="middle" font-size="20" font-weight="700" fill="#7A1F19" ' + f + '>1 → 2 → 3 顺时针</text>' +
      '<rect x="654" y="246" width="192" height="130" rx="14" fill="#E7EEF9" stroke="' + C + '" stroke-width="2"/><text x="750" y="324" text-anchor="middle" font-size="62" font-weight="900" fill="' + C + '" ' + fb + '>S</text><text x="750" y="356" text-anchor="middle" font-size="20" font-weight="700" fill="#0F2F6E" ' + f + '>1 → 2 → 3 逆时针</text>' +
      '<text x="654" y="410" font-size="19" font-weight="600" fill="' + M + '" ' + f + '>翻楔形键 / 换两个基团 → R ↔ S 立即互换</text>' +
      '</svg>';
  }
  function cipEZ() {
    const C = "var(--cobalt)", R = "var(--red)", T = "var(--teal)", I = "var(--ink)", M = "var(--muted)";
    const f = 'font-family="Noto Sans SC, sans-serif"'; const fb = 'font-family="Bahnschrift, sans-serif"';
    function mol(cx, cy, kind) {
      // C=C horizontal centered at cx,cy
      const hi = "var(--red)";
      const leftTop = true, rightTop = kind === "Z";
      let s = '<line x1="' + (cx - 46) + '" y1="' + cy + '" x2="' + (cx + 46) + '" y2="' + cy + '" stroke="' + I + '" stroke-width="7"/><line x1="' + (cx - 40) + '" y1="' + (cy + 13) + '" x2="' + (cx + 40) + '" y2="' + (cy + 13) + '" stroke="' + I + '" stroke-width="6"/>';
      s += '<text x="' + (cx - 22) + '" y="' + (cy - 18) + '" font-size="24" font-weight="800" fill="' + I + '" ' + fb + '>C</text><text x="' + (cx + 4) + '" y="' + (cy - 18) + '" font-size="24" font-weight="800" fill="' + I + '" ' + fb + '>C</text>';
      // left groups: high top, low bottom
      s += '<line x1="' + (cx - 46) + '" y1="' + (cy - 18) + '" x2="' + (cx - 86) + '" y2="' + (cy - 72) + '" stroke="' + I + '" stroke-width="6"/><circle cx="' + (cx - 92) + '" cy="' + (cy - 84) + '" r="22" fill="' + hi + '"/><text x="' + (cx - 92) + '" y="' + (cy - 76) + '" text-anchor="middle" font-size="21" font-weight="800" fill="#fff" ' + fb + '>高</text>';
      s += '<line x1="' + (cx - 46) + '" y1="' + (cy + 18) + '" x2="' + (cx - 86) + '" y2="' + (cy + 64) + '" stroke="' + I + '" stroke-width="6"/><circle cx="' + (cx - 92) + '" cy="' + (cy + 76) + '" r="22" fill="#D9D4CA"/><text x="' + (cx - 92) + '" y="' + (cy + 84) + '" text-anchor="middle" font-size="21" font-weight="800" fill="' + I + '" ' + fb + '>低</text>';
      // right groups
      const ry1 = rightTop ? (cy - 84) : (cy + 76), ry2 = rightTop ? (cy + 76) : (cy - 84);
      s += '<line x1="' + (cx + 46) + '" y1="' + (cy - 18) + '" x2="' + (cx + 84) + '" y2="' + (ry1 - (rightTop ? 0 : -0)) + '" stroke="' + I + '" stroke-width="6"/>';
      // simpler: draw explicit lines to endpoints
      if (rightTop) {
        s += '<line x1="' + (cx + 46) + '" y1="' + (cy - 18) + '" x2="' + (cx + 86) + '" y2="' + (cy - 72) + '" stroke="' + I + '" stroke-width="6"/><circle cx="' + (cx + 92) + '" cy="' + (cy - 84) + '" r="22" fill="' + hi + '"/><text x="' + (cx + 92) + '" y="' + (cy - 76) + '" text-anchor="middle" font-size="21" font-weight="800" fill="#fff" ' + fb + '>高</text>';
        s += '<line x1="' + (cx + 46) + '" y1="' + (cy + 18) + '" x2="' + (cx + 86) + '" y2="' + (cy + 64) + '" stroke="' + I + '" stroke-width="6"/><circle cx="' + (cx + 92) + '" cy="' + (cy + 76) + '" r="22" fill="#D9D4CA"/><text x="' + (cx + 92) + '" y="' + (cy + 84) + '" text-anchor="middle" font-size="21" font-weight="800" fill="' + I + '" ' + fb + '>低</text>';
      } else {
        s += '<line x1="' + (cx + 46) + '" y1="' + (cy - 18) + '" x2="' + (cx + 86) + '" y2="' + (cy - 64) + '" stroke="' + I + '" stroke-width="6"/><circle cx="' + (cx + 92) + '" cy="' + (cy - 76) + '" r="22" fill="#D9D4CA"/><text x="' + (cx + 92) + '" y="' + (cy - 68) + '" text-anchor="middle" font-size="21" font-weight="800" fill="' + I + '" ' + fb + '>低</text>';
        s += '<line x1="' + (cx + 46) + '" y1="' + (cy + 18) + '" x2="' + (cx + 86) + '" y2="' + (cy + 72) + '" stroke="' + I + '" stroke-width="6"/><circle cx="' + (cx + 92) + '" cy="' + (cy + 84) + '" r="22" fill="' + hi + '"/><text x="' + (cx + 92) + '" y="' + (cy + 92) + '" text-anchor="middle" font-size="21" font-weight="800" fill="#fff" ' + fb + '>高</text>';
      }
      return s;
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 450">' +
      '<rect x="24" y="30" width="396" height="330" rx="18" fill="#F1F6FB" stroke="' + C + '" stroke-width="2"/>' + mol(222, 190, "Z") +
      '<text x="222" y="330" text-anchor="middle" font-size="40" font-weight="900" fill="' + C + '" ' + fb + '>Z</text>' +
      '<text x="24" y="408" font-size="22" font-weight="700" fill="' + I + '" ' + f + '>两个高优先级基团在双键同侧</text>' +
      '<rect x="460" y="30" width="396" height="330" rx="18" fill="#FDF1EE" stroke="' + R + '" stroke-width="2"/>' + mol(658, 190, "E") +
      '<text x="658" y="330" text-anchor="middle" font-size="40" font-weight="900" fill="' + R + '" ' + fb + '>E</text>' +
      '<text x="460" y="408" font-size="22" font-weight="700" fill="' + I + '" ' + f + '>两个高优先级基团在双键异侧</text>' +
      '</svg>';
  }
  function cipPM() {
    const C = "var(--cobalt)", R = "var(--red)", T = "var(--teal)", I = "var(--ink)", M = "var(--muted)";
    const f = 'font-family="Noto Sans SC, sans-serif"'; const fb = 'font-family="Bahnschrift, sans-serif"';
    function helix(cx, cy, dir) {
      let d = ""; const turns = 2.15, N = 90, r = 86, rise = 92, stepY = 13;
      for (let i = 0; i <= N; i++) {
        const t = i / N * turns * Math.PI * 2;
        const x = cx + dir * r * Math.cos(t + Math.PI / 2) * (1 - 0.06 * i / N);
        const y = cy - rise * (i / N - 0.5) * 2 + stepY * Math.sin(t + Math.PI / 2) * 0.58;
        d += (i ? " L" : "M") + f2(x) + " " + f2(y);
      }
      return '<path d="' + d + '" fill="none" stroke="' + (dir > 0 ? C : R) + '" stroke-width="24" stroke-linecap="round" stroke-linejoin="round" opacity=".92"/><path d="' + d + '" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".55"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 450">' +
      '<rect x="24" y="24" width="396" height="342" rx="18" fill="#F1F6FB" stroke="' + C + '" stroke-width="2"/>' + helix(222, 206, 1) +
      '<text x="60" y="96" font-size="74" font-weight="900" fill="' + C + '" ' + fb + '>P</text><text x="72" y="344" font-size="24" font-weight="800" fill="' + C + '" ' + f + '>右手螺旋</text><text x="24" y="408" font-size="21" font-weight="600" fill="' + I + '" ' + f + '>右手握住螺旋轴，指尖沿前进方向</text>' +
      '<rect x="460" y="24" width="396" height="342" rx="18" fill="#FDF1EE" stroke="' + R + '" stroke-width="2"/>' + helix(658, 206, -1) +
      '<text x="496" y="96" font-size="74" font-weight="900" fill="' + R + '" ' + fb + '>M</text><text x="508" y="344" font-size="24" font-weight="800" fill="' + R + '" ' + f + '>左手螺旋</text><text x="460" y="408" font-size="21" font-weight="600" fill="' + I + '" ' + f + '>左手握住螺旋轴，指尖沿前进方向</text>' +
      '</svg>';
  }

  // ---------------- header / shell ----------------
  function shellHTML(sh, ch) {
    const cno = sh.chapter;
    const dots = cno === 0 ? "" : '<div class="chdots">' + Array.from({ length: 9 }, (_, i) => '<b class="' + (i + 1 < cno ? "done" : i + 1 === cno ? "now" : "") + '"></b>').join("") + '</div>';
    const top = '<div class="topbar"><div class="brandmark"><i></i></div><span class="brandname">CARBENE</span><span class="brandver">v1.0.0</span><span class="topspacer"></span>' + dots + '<div class="chead"><span class="chnum">' + (cno === 0 ? "PRO" : String(cno).padStart(2, "0")) + '</span><span class="ct">' + (cno === 0 ? "开篇引入" : "第 " + cno + " 章 · " + ch.title) + '</span></div><span class="clock">' + fmt(sh.startSec) + ' / ' + fmt(DATA.totalSec) + '</span></div><div class="topline"></div>';
    const title = '<div class="titleblock"><div class="kicker">' + sh.kicker + '</div><h1 class="' + (sh.title.length > 22 ? "xlong" : sh.title.length > 17 ? "long" : "") + '">' + sh.title + '</h1></div>';
    const footer = '<div class="tfoot"><span>CARBENE 1.0.0 · 开源本地化学工作台</span><span class="tf-r">github.com/Moscenk/Carbene · AGPL-3.0</span></div>';
    return { top, title, footer };
  }

  window.__showShot = async function (id) {
    if (!DATA) throw new Error("plate data not loaded");
    const sh = DATA.shots[id]; if (!sh) throw new Error("unknown shot " + id);
    const ch = DATA.chapters[sh.chapter];
    const { top, title, footer } = shellHTML(sh, ch);
    const bodyFn = B[sh.layout] || B.screen;
    document.body.className = "";
    stage.className = "";
    stage.innerHTML = '<div class="bg-layer"></div>' + top + title + bodyFn(sh) + footer;
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const imgs = Array.from(stage.querySelectorAll("img"));
    await Promise.all(imgs.map((im) => im.complete ? Promise.resolve() : new Promise((res) => { im.onload = res; im.onerror = res; })));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    layoutCrops(stage);
    window.__lastShot = id;
    return true;
  };

  window.__renderCover = async function (mode) {
    const is43 = mode === "4x3";
    document.body.className = "cover" + (is43 ? " cover43" : "");
    stage.className = "";
    const shots = is43
      ? [["clar", "cell", "Clar 六隅体 / 开壳双自由基"], ["stereo", "cell", "2D ↔ 3D · 离域大 π 键"], ["nuc_canvas", "wide", "核化学实验室 · ¹⁹²Ir 衰变链"]]
      : [["clar", "cell", "Clar 六隅体 / 开壳双自由基"], ["coord", "c60", "无 Halo 精确断口 · C₆₀"], ["stereo", "cell", "3D 离域大 π 键"], ["nuc_canvas", "cell", "¹⁹²Ir 衰变链 · γ 光子产物"]];
    function coverShot(key, kind, label) {
      let crop = "";
      if (key === "clar") crop = is43 ? "33,95,686,645" : "33,95,686,645";
      else if (key === "coord") crop = "1060,762,500,575";
      else if (key === "stereo") crop = "1560,430,600,660";
      else if (key === "nuc_canvas") crop = is43 ? "420,285,1230,1010" : "850,310,620,690";
      return '<div class="cover-shot"><div class="clabel">' + label + '</div>' + cropHTML({ src: key, crop: crop ? crop.split(",").map(Number) : null, fit: "cover" }) + '</div>';
    }
    stage.innerHTML = '<div class="cover-wrap"><div class="cover-top"><div class="brandmark"><i></i></div><span class="brandname">CARBENE</span><span class="brandver">v1.0.0</span><span class="cover-tag"><em>45 MIN</em> 完整教程 · 9 章实操</span></div>' +
      '<div class="cover-main"><div class="cover-left"><div class="ck">OPEN-SOURCE LOCAL CHEMISTRY WORKBENCH</div><h2>开源化学工作台<br><span class="hl">45 分钟完整教程</span></h2><div class="csub">从 2D 出版级绘图、Clar 芳香性与 3D 离域大 π 键，到全维立体化学、反应推演、56.7 万离线库与核化学实验室。</div><div class="ctime">45:00 <small>9 CHAPTERS · FULL TUTORIAL</small></div><div class="ctags"><span class="pill">2D / 3D</span><span class="pill">Clar 芳香性</span><span class="pill">R/S · E/Z · P/M</span><span class="pill">反应与溶剂安全</span><span class="pill">核化学</span></div></div>' +
      '<div class="cover-right">' + shots.map(([k, c, l]) => coverShot(k, c, l)).join("") + '</div></div>' +
      '<div class="cover-foot"><span>在线体验</span><span class="url">carbene.pages.dev</span><span class="sep">|</span><span>开源仓库</span><span class="url">github.com/Moscenk/Carbene</span><span class="lic">AGPL-3.0 · Windows / Web / 便携包</span></div></div>';
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const imgs = Array.from(stage.querySelectorAll("img"));
    await Promise.all(imgs.map((im) => im.complete ? Promise.resolve() : new Promise((res) => { im.onload = res; im.onerror = res; })));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    layoutCrops(stage);
    return true;
  };

  window.__ready = fetch("/.tutorial-build/plate_data.json").then((r) => r.json()).then((d) => { DATA = d; window.__data = d; return true; }).catch((e) => { console.error("plate data load failed", e); window.__loadError = String(e); throw e; });
})();
