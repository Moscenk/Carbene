/**
 * Carbene v1.0.0 极简高辨识度双比例封面 HTML 模板（16:9 & 4:3）
 *
 * 视觉精简原则：
 *  - 仅保留 3 层核心视觉焦点：品牌标 + 超大主标 + 3 条大字核心卖点 + 单一高清实机主图（2D 反应画布 + 3D 过渡态特写）
 *  - 精准裁除截图中细碎菜单栏、底部工具条、播放控件与原子坐标表
 *  - 严格避让 B 站右下角时长角标遮挡区
 */

const LOGO_SVG = (size) => `
  <svg width="${size}" height="${size}" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;box-shadow:0 8px 20px rgba(24,23,21,0.14)">
    <rect x="0" y="0" width="100" height="100" fill="#FFFFFF"/>
    <rect x="1.5" y="1.5" width="97" height="97" fill="none" stroke="#181715" stroke-width="3.5"/>
    <polyline points="16.5,67 50,52.5 83.5,67" fill="none" stroke="#000000" stroke-width="9" stroke-linecap="square" stroke-linejoin="miter"/>
    <circle cx="37.5" cy="32" r="7.2" fill="#FF0000"/>
    <circle cx="62.5" cy="32" r="7.2" fill="#FF0000"/>
  </svg>
`;

const COMMON_CSS = `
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
    overflow: hidden;
    background: #F5F3EE;
    color: #181715;
    font-family: 'Sarasa UI SC', 'Microsoft YaHei', sans-serif;
  }
  .grid-overlay {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(24,23,21,0.048) 1px, transparent 1px),
      linear-gradient(90deg, rgba(24,23,21,0.048) 1px, transparent 1px);
    background-size: 50px 50px;
    mask-image: radial-gradient(ellipse 96% 94% at 50% 50%, black 48%, transparent 100%);
    pointer-events: none;
  }
  .top-stripe {
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 8px;
    background: linear-gradient(90deg, #C8231B 0%, #D9480F 38%, #1446A0 76%, #0891B2 100%);
  }
  .left-bar {
    position: absolute;
    left: 0; top: 8px; bottom: 0;
    width: 12px;
    background: linear-gradient(180deg, #C8231B 0%, #D9480F 50%, #1446A0 100%);
  }
  .shot-frame {
    position: absolute;
    border-radius: 10px;
    background: #FAF9F6;
    border: 2.5px solid #262522;
    overflow: hidden;
    box-shadow:
      0 26px 60px rgba(24, 23, 21, 0.18),
      0 6px 18px rgba(24, 23, 21, 0.08);
  }
  .shot-frame img {
    position: absolute;
    max-width: none;
    image-rendering: -webkit-optimize-contrast;
  }
`;

export function buildCleanCover16x9Html({ heroSrc }) {
  // 源帧 02_auto_predict/f_0071.jpg = 1760 × 920
  // 干净 2D 反应画布：x ∈ [208, 984] (776px), y ∈ [190, 675] (485px)
  // 干净 3D TS‡ 视口：x ∈ [1175, 1470] (295px, center 1322), y ∈ [335, 615] (280px, center 475)
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  ${COMMON_CSS}
  html, body, .canvas { width: 1920px; height: 1080px; }
  .canvas {
    position: relative;
    background:
      radial-gradient(ellipse 840px 660px at 14% 22%, rgba(200, 35, 27, 0.09) 0%, rgba(200, 35, 27, 0) 68%),
      radial-gradient(ellipse 920px 760px at 84% 72%, rgba(20, 70, 160, 0.10) 0%, rgba(20, 70, 160, 0) 70%),
      #F5F3EE;
  }

  /* 左上极简大标题区 (x: 72..700, y: 80..632) */
  .hero-copy {
    position: absolute;
    left: 72px;
    top: 84px;
    width: 632px;
    height: 548px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .brand-name {
    font-size: 52px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #181715;
    line-height: 1;
  }
  .badge-red {
    padding: 10px 20px;
    background: #C8231B;
    color: #FFFFFF;
    font-size: 23px;
    font-weight: 800;
    border-radius: 5px;
    line-height: 1;
    box-shadow: 0 6px 16px rgba(200, 35, 27, 0.25);
  }
  .title-1 {
    font-size: 104px;
    font-weight: 800;
    line-height: 1.08;
    letter-spacing: -0.025em;
    color: #181715;
  }
  .title-2 {
    font-size: 104px;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: -0.025em;
    background: linear-gradient(105deg, #C8231B 0%, #D9480F 62%, #E8590C 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    margin-top: 8px;
  }
  .subtitle {
    display: flex;
    align-items: center;
    gap: 14px;
    font-size: 30px;
    font-weight: 700;
    color: #47443D;
    line-height: 1.2;
  }
  .sub-dot {
    width: 11px;
    height: 11px;
    border-radius: 999px;
    background: #C8231B;
    flex-shrink: 0;
  }

  /* 右上单一超大实机窗口 (x: 736..1856 => 1120×556) */
  .hero-window {
    left: 736px;
    top: 80px;
    width: 1120px;
    height: 556px;
    display: flex;
    flex-direction: column;
  }
  .hero-topbar {
    height: 52px;
    background: #181715;
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 24px;
    flex-shrink: 0;
  }
  .topbar-left {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 24px;
    font-weight: 800;
  }
  .rec-dot {
    width: 12px;
    height: 12px;
    border-radius: 999px;
    background: #EF4444;
    box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.25);
  }
  .topbar-right {
    padding: 6px 14px;
    background: #0891B2;
    border-radius: 4px;
    font-size: 20px;
    font-weight: 800;
    color: #FFFFFF;
  }
  .hero-split {
    flex: 1;
    display: flex;
    background: #FAF9F6;
  }
  .pane-2d {
    position: relative;
    width: 796px;
    height: 100%;
    overflow: hidden;
    border-right: 2.5px solid #DEDAD0;
    background: #FAF9F5;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .crop-2d {
    position: relative;
    width: 772px;
    height: 420px;
    overflow: hidden;
    background: #FAF9F5;
  }
  /* 精确裁除顶部工具栏 (y<=186) 与底部浮动条 (y>=638)，完整保留四卡片 [198..1018]×[188..634] (s=0.9415) */
  .crop-2d img {
    width: 1657px;
    height: 866px;
    left: -186px;
    top: -177px;
  }
  .pane-3d {
    position: relative;
    flex: 1;
    height: 100%;
    background: #F9F8F4;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .crop-3d {
    position: relative;
    width: 288px;
    height: 320px;
    overflow: hidden;
    background: #F9F8F4;
  }
  /* 实测 3D 球棍中心 (1330, 494)，放大 s=1.48 居中特写，绝不触及底部播放条 */
  .crop-3d img {
    width: 2605px;
    height: 1362px;
    left: -1824px;
    top: -571px;
  }

  /* 底部 3 大核心卖点横排（x: 72..1656，右下角 x>1680 留空避让 B 站时长角标） */
  .pillars {
    position: absolute;
    left: 72px;
    top: 704px;
    width: 1584px;
    height: 196px;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 28px;
  }
  .pillar {
    position: relative;
    background: #FFFFFF;
    border: 2px solid #D8D3C8;
    border-top: 8px solid var(--ac, #C8231B);
    border-radius: 8px;
    padding: 32px 32px;
    box-shadow: 0 12px 28px rgba(24, 23, 21, 0.08);
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 14px;
  }
  .pillar-title {
    font-size: 44px;
    font-weight: 800;
    color: #181715;
    letter-spacing: -0.015em;
    line-height: 1.1;
  }
  .pillar-sub {
    font-size: 26px;
    font-weight: 700;
    color: #57534B;
    line-height: 1.2;
  }
  .pillar-tag {
    position: absolute;
    right: 26px;
    top: 24px;
    font-size: 18px;
    font-weight: 800;
    color: var(--ac, #C8231B);
    letter-spacing: 0.05em;
  }

  .footer-url {
    position: absolute;
    left: 72px;
    bottom: 52px;
    display: inline-flex;
    align-items: center;
    gap: 16px;
    font-size: 24px;
    font-weight: 700;
    color: #57534B;
  }
  .footer-url strong {
    color: #1446A0;
    font-weight: 800;
    letter-spacing: 0.01em;
  }
  .footer-sep {
    width: 2px;
    height: 20px;
    background: #C9C3B7;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="grid-overlay"></div>
    <div class="top-stripe"></div>
    <div class="left-bar"></div>

    <div class="hero-copy">
      <div class="brand-row">
        ${LOGO_SVG(68)}
        <span class="brand-name">Carbene</span>
        <span class="badge-red">开源免费</span>
      </div>
      <div>
        <div class="title-1">在屏幕里</div>
        <div class="title-2">模拟化学反应</div>
      </div>
      <div class="subtitle">
        <span class="sub-dot"></span>
        <span>学生与爱好者的开源离线实验室</span>
      </div>
    </div>

    <div class="shot-frame hero-window">
      <div class="hero-topbar">
        <div class="topbar-left">
          <span class="rec-dot"></span>
          <span>实机界面 · 自动推演 Sₙ2 反应</span>
        </div>
        <div class="topbar-right">3D 过渡态 TS‡</div>
      </div>
      <div class="hero-split">
        <div class="pane-2d">
          <div class="crop-2d">
            <img src="${heroSrc}" alt="2D Auto Reaction Canvas" />
          </div>
        </div>
        <div class="pane-3d">
          <div class="crop-3d">
            <img src="${heroSrc}" alt="3D Transition State" />
          </div>
        </div>
      </div>
    </div>

    <div class="pillars">
      <div class="pillar" style="--ac:#C8231B">
        <span class="pillar-tag">CORE</span>
        <div class="pillar-title">自动反应推演</div>
        <div class="pillar-sub">产物预测 · ΔG 与能垒</div>
      </div>
      <div class="pillar" style="--ac:#0891B2">
        <span class="pillar-tag">3D TS‡</span>
        <div class="pillar-title">3D 过渡态动画</div>
        <div class="pillar-sub">成键断键 · 实时轨迹</div>
      </div>
      <div class="pillar" style="--ac:#1446A0">
        <span class="pillar-tag">OFFLINE</span>
        <div class="pillar-title">零 Python 运行</div>
        <div class="pillar-sub">本地离线 · 开箱即用</div>
      </div>
    </div>

    <div class="footer-url">
      <span>在线试玩</span>
      <strong>carbene.pages.dev</strong>
      <span class="footer-sep"></span>
      <span>Win / Mac / Linux / Android</span>
    </div>
  </div>
</body>
</html>`;
}

export function buildCleanCover4x3Html({ heroSrc }) {
  // 专用 1440 × 1080（4:3）极简封面：上大标题 + 3 条大字卖点，下单一超大宽幅实机窗口（y=438..994 严格避让 B 站角标）
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  ${COMMON_CSS}
  html, body, .canvas { width: 1440px; height: 1080px; }
  .canvas {
    position: relative;
    background:
      radial-gradient(ellipse 760px 560px at 14% 18%, rgba(200, 35, 27, 0.09) 0%, rgba(200, 35, 27, 0) 68%),
      radial-gradient(ellipse 840px 660px at 84% 78%, rgba(20, 70, 160, 0.10) 0%, rgba(20, 70, 160, 0) 70%),
      #F5F3EE;
  }

  .header-band {
    position: absolute;
    left: 60px;
    right: 60px;
    top: 52px;
    height: 356px;
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    gap: 40px;
  }
  .header-left {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 780px;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .brand-name {
    font-size: 46px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #181715;
    line-height: 1;
  }
  .badge-red {
    padding: 9px 18px;
    background: #C8231B;
    color: #FFFFFF;
    font-size: 22px;
    font-weight: 800;
    border-radius: 5px;
    line-height: 1;
    box-shadow: 0 5px 14px rgba(200, 35, 27, 0.25);
  }
  .title-1 {
    font-size: 98px;
    font-weight: 800;
    line-height: 1.07;
    letter-spacing: -0.025em;
    color: #181715;
  }
  .title-2 {
    font-size: 100px;
    font-weight: 800;
    line-height: 1.09;
    letter-spacing: -0.025em;
    background: linear-gradient(105deg, #C8231B 0%, #D9480F 62%, #E8590C 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    margin-top: 6px;
  }

  .header-right {
    width: 500px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 16px;
    padding-bottom: 4px;
  }
  .point-item {
    display: flex;
    align-items: center;
    gap: 14px;
    background: #FFFFFF;
    border: 2px solid #D8D3C8;
    border-left: 8px solid var(--ac, #C8231B);
    border-radius: 6px;
    padding: 18px 24px;
    box-shadow: 0 8px 20px rgba(24, 23, 21, 0.08);
  }
  .point-text {
    font-size: 33px;
    font-weight: 800;
    color: #181715;
    line-height: 1.1;
  }
  .point-chip {
    margin-left: auto;
    font-size: 18px;
    font-weight: 800;
    color: var(--ac, #C8231B);
  }

  /* 下半屏单一超大宽幅实机窗口 (1320×554, y=440..994) */
  .hero-window {
    left: 60px;
    top: 440px;
    width: 1320px;
    height: 554px;
    display: flex;
    flex-direction: column;
  }
  .hero-topbar {
    height: 50px;
    background: #181715;
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 22px;
    flex-shrink: 0;
  }
  .topbar-left {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 22px;
    font-weight: 800;
  }
  .rec-dot {
    width: 11px;
    height: 11px;
    border-radius: 999px;
    background: #EF4444;
    box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.25);
  }
  .topbar-right {
    padding: 5px 14px;
    background: #0891B2;
    border-radius: 4px;
    font-size: 19px;
    font-weight: 800;
    color: #FFFFFF;
  }
  .hero-split {
    flex: 1;
    display: flex;
    background: #FAF9F6;
  }
  .split-2d {
    position: relative;
    width: 856px;
    height: 100%;
    overflow: hidden;
    border-right: 2.5px solid #DEDAD0;
    background: #FAF9F5;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .crop-2d-4x3 {
    position: relative;
    width: 820px;
    height: 446px;
    overflow: hidden;
    background: #FAF9F5;
  }
  /* 1:1 零插值锐利裁切：完整展示四卡片 [198..1018]×[188..634]，彻底去顶/底工具栏 */
  .crop-2d-4x3 img {
    width: 1760px;
    height: 920px;
    left: -198px;
    top: -188px;
  }
  .split-3d {
    position: relative;
    flex: 1;
    height: 100%;
    background: #F9F8F4;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .crop-3d {
    position: relative;
    width: 360px;
    height: 366px;
    overflow: hidden;
    background: #F9F8F4;
  }
  /* 实测 3D 球棍中心 (1330, 494)，放大 s=1.65 居中特写 */
  .crop-3d img {
    width: 2904px;
    height: 1518px;
    left: -2015px;
    top: -632px;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="grid-overlay"></div>
    <div class="top-stripe"></div>
    <div class="left-bar"></div>

    <div class="header-band">
      <div class="header-left">
        <div class="brand-row">
          ${LOGO_SVG(60)}
          <span class="brand-name">Carbene</span>
          <span class="badge-red">开源免费</span>
        </div>
        <div>
          <div class="title-1">在屏幕里</div>
          <div class="title-2">模拟化学反应</div>
        </div>
      </div>

      <div class="header-right">
        <div class="point-item" style="--ac:#C8231B">
          <span class="point-text">自动反应推演</span>
          <span class="point-chip">产物 · ΔG</span>
        </div>
        <div class="point-item" style="--ac:#0891B2">
          <span class="point-text">3D 过渡态动画</span>
          <span class="point-chip">TS‡</span>
        </div>
        <div class="point-item" style="--ac:#1446A0">
          <span class="point-text">零 Python 本地运行</span>
          <span class="point-chip">OFFLINE</span>
        </div>
      </div>
    </div>

    <div class="shot-frame hero-window">
      <div class="hero-topbar">
        <div class="topbar-left">
          <span class="rec-dot"></span>
          <span>实机界面 · 自动推演 Sₙ2 反应</span>
        </div>
        <div class="topbar-right">3D 过渡态 TS‡</div>
      </div>
      <div class="hero-split">
        <div class="split-2d">
          <div class="crop-2d-4x3">
            <img src="${heroSrc}" alt="2D Auto Reaction Canvas" />
          </div>
        </div>
        <div class="split-3d">
          <div class="crop-3d">
            <img src="${heroSrc}" alt="3D Transition State" />
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}
