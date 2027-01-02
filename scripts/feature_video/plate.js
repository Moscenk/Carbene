(() => {
  const root = document.getElementById('root');

  function esc(s) {
    return String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  }

  function carbeneSvg(size = 86) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
      <polygon points="60,12 101.6,36 101.6,84 60,108 18.4,84 18.4,36" fill="#FFFFFF" stroke="#18191C" stroke-width="8" stroke-linejoin="round"/>
      <circle cx="60" cy="60" r="24" stroke="#C8231B" stroke-width="6"/>
      <circle cx="51" cy="115" r="4.5" fill="#1B4E9B"/>
      <circle cx="69" cy="115" r="4.5" fill="#1B4E9B"/>
    </svg>`;
  }

  function shell(eyebrow, ver, title, subtitle, bodyHtml) {
    return `<div class="plate">
      <div class="topbar">
        <div class="eyebrow"><span class="dot"></span><span>${esc(eyebrow)}</span></div>
        <div class="ver-pill">CARBENE v${esc(ver)} · LOCAL-FIRST</div>
      </div>
      <h1 class="title">${esc(title)}</h1>
      <p class="subtitle">${esc(subtitle)}</p>
      ${bodyHtml}
    </div>`;
  }

  function renderPlate(recipe, proj, posters = []) {
    const v = proj.version || '1.5.0';
    const st = proj.stats || {};

    if (recipe === 'overview_arch') {
      return shell(
        'ARCHITECTURE OVERVIEW · 核心架构', v,
        '本地优先、开源免费的下一代化学实验室',
        '桌面端（Tauri + Rust）与网页端（WASM + Cloudflare）共享同一套计算核心与交互界面',
        `<div class="grid-4" style="margin-bottom:26px;">
          <div class="card accent"><div class="stat-big accent">${esc(st.substances || '567,468')}</div><div class="stat-label">离线物质库条目（含 ${esc(st.curated || '10,035')} 精校）</div></div>
          <div class="card blue"><div class="stat-big blue">${esc(st.rustLoc || '31,845')}</div><div class="stat-label">纯 Rust chem-core 核心代码行</div></div>
          <div class="card green"><div class="stat-big green">${esc(st.rustTests || '99/99')}</div><div class="stat-label">Rust 单元测试（0 unwrap 门禁）</div></div>
          <div class="card amber"><div class="stat-big">${esc(st.onnxTotal || '32')}</div><div class="stat-label">端侧 ONNX 推理模型上限</div></div>
        </div>
        <div class="grid-3">
          <div class="card">
            <h2>1 · 交互与绘图层</h2>
            <ul>
              <li>无限画布、单栏 / 多栏 / 全屏零空隙停靠</li>
              <li>2D 键线式、IUPAC GR-2.3 超原子缩写</li>
              <li>广义 Clar 大派键与居中 k Πₘⁿ 标注</li>
              <li>100% 中英双语实时切换（0 泄露审计）</li>
            </ul>
          </div>
          <div class="card">
            <h2>2 · 纯 Rust 计算内核</h2>
            <ul>
              <li>SCC-EHT 全价电子量子求解与 d 轨道基组</li>
              <li>Klopman-Salem 前线轨道反应配对</li>
              <li>水相 GEM 溶剂储库 + 氧化还原前置门控</li>
              <li>CIP 立体化学、四谱模拟与通用异构枚举</li>
            </ul>
          </div>
          <div class="card">
            <h2>3 · 全平台零订阅交付</h2>
            <ul>
              <li>Windows（Lite / Standard / Extended）</li>
              <li>macOS · Linux · Android 原生打包</li>
              <li>Web Demo：carbene.pages.dev 即开即用</li>
              <li>AGPL-3.0 开源协议 · 零静默数据上传</li>
            </ul>
          </div>
        </div>`
      );
    }

    if (recipe === 'editions_matrix') {
      return shell(
        'EDITION MATRIX · 三档发行版', v,
        '按设备与算力需求自由选择 · 零功能锁定',
        '全部版本内置完整 56.7 万离线物质库、304+ 反应模板、12 张参考表与纯 Rust 内核',
        `<div class="grid-3">
          <div class="card blue">
            <div class="chip" style="align-self:flex-start;">LITE · 轻量版</div>
            <h2>16 个基础端侧模型</h2>
            <ul>
              <li>最小安装包体积，启动最快</li>
              <li>完整 2D/3D 编辑、立体化学与四谱</li>
              <li>完整离线物质库、周期表与核化学</li>
              <li>适合课堂投影、轻薄本与快速体验</li>
            </ul>
          </div>
          <div class="card amber">
            <div class="chip" style="align-self:flex-start;background:#FFF4E0;border-color:#E0B973;">STANDARD · 标准版</div>
            <h2>24 个进阶端侧模型</h2>
            <ul>
              <li>包含 Lite 全部能力与参考数据</li>
              <li>新增图像识图 OCSR 基础推理模型</li>
              <li>增强反应排序、选择性与安全初评</li>
              <li>适合日常化学学习与实验教学</li>
            </ul>
          </div>
          <div class="card accent">
            <div class="chip" style="align-self:flex-start;background:#FCE8E6;border-color:#E09A95;color:#A11A13;">EXTENDED · 扩展版</div>
            <h2>32 个完整端侧模型</h2>
            <ul>
              <li>ReactionT5v2 INT8 量化反应生成</li>
              <li>Physchem-GNN-v2 与 GraphEdit-BE</li>
              <li>一键联动本地 GFN2-xTB 与 OpenBabel</li>
              <li>适合离线重算力科研与深度探索</li>
            </ul>
          </div>
        </div>
        <div class="card" style="margin-top:26px;flex:none;padding:20px 28px;flex-direction:row;align-items:center;justify-content:space-between;">
          <div style="font-size:22px;font-family:'Sarasa UI SC SemiBold',sans-serif;">统一开源协议：<span style="color:var(--accent);">AGPL-3.0</span> · Web 端免安装试玩：<span style="color:var(--blue);font-family:'Sarasa Mono SC',monospace;">${esc(proj.webUrl)}</span></div>
          <div class="chip">Windows · macOS · Linux · Android · Web</div>
        </div>`
      );
    }

    if (recipe === 'clar_inorganic_rules') {
      return shell(
        '2D RENDERING PRINCIPLES · 二维渲染规范', v,
        '广义 Clar 大派键统计与通用无机路易斯拓扑',
        '所有几何参数标准化、避免遮挡裁切，并在开启 Π 显示前后独立核算形式电荷',
        `<div class="grid-2">
          <div class="card accent">
            <h2>广义 Clar 与大派键统计口径</h2>
            <svg viewBox="0 0 640 240" width="100%" height="230" style="background:#FAF8F3;border-radius:8px;border:1px solid #DFD9CC;">
              <g transform="translate(115,108)">
                <polygon points="0,-58 50,-29 50,29 0,58 -50,29 -50,-29" fill="none" stroke="#18191C" stroke-width="4" stroke-linejoin="round"/>
                <circle cx="0" cy="0" r="34" fill="none" stroke="#C8231B" stroke-width="3.2"/>
                <text x="0" y="96" text-anchor="middle" font-size="22" font-family="Sarasa Mono SC" fill="#18191C">单环内居中 Π₆⁶</text>
              </g>
              <g transform="translate(360,108)">
                <polygon points="-50,-50 0,-76 50,-50 50,12 0,40 -50,12" fill="none" stroke="#18191C" stroke-width="4" stroke-linejoin="round"/>
                <polygon points="50,-50 100,-76 150,-50 150,12 100,40 50,12" fill="none" stroke="#18191C" stroke-width="4" stroke-linejoin="round"/>
                <circle cx="0" cy="-18" r="28" fill="none" stroke="#C8231B" stroke-width="3"/>
                <line x1="28" y1="-18" x2="72" y2="-18" stroke="#1B4E9B" stroke-width="3" stroke-dasharray="6,5"/>
                <polygon points="78,-18 68,-24 68,-12" fill="#1B4E9B"/>
                <text x="50" y="96" text-anchor="middle" font-size="22" font-family="Sarasa Mono SC" fill="#18191C">多环外侧居中 Π₁₀¹⁰</text>
              </g>
            </svg>
            <ul>
              <li>单闭合环：内切圆半径 − 0.2× 键长，纯实线绘制</li>
              <li>多环/非环：统一置于图形正下方，严格水平居中</li>
              <li>系数与 Π 间增加间距，多位数无粘连</li>
              <li>外挂 Π 包围盒纳入 viewBox，避免边缘裁切</li>
            </ul>
          </div>
          <div class="card blue">
            <h2>通用无机路易斯骨架合成器</h2>
            <svg viewBox="0 0 640 240" width="100%" height="230" style="background:#FAF8F3;border-radius:8px;border:1px solid #DFD9CC;">
              <text x="160" y="54" text-anchor="middle" font-size="20" font-family="Sarasa UI SC SemiBold" fill="#9E2A2B">旧方式：散装原子/误标自由基</text>
              <g transform="translate(80,130)" font-family="Sarasa Mono SC" font-size="24" fill="#595D66">
                <text x="0" y="0">Na⁺</text><text x="72" y="0">·O·</text><text x="148" y="0">Si</text>
                <text x="34" y="46">Na⁺</text><text x="112" y="46">·O·</text>
              </g>
              <line x1="320" y1="24" x2="320" y2="216" stroke="#CFC8BA" stroke-width="2" stroke-dasharray="6,6"/>
              <text x="480" y="42" text-anchor="middle" font-size="20" font-family="Sarasa UI SC SemiBold" fill="#1E6F4E">v1.5.0：成键规范与离子对</text>
              <g transform="translate(480,148)" font-family="Sarasa Mono SC" font-size="26" fill="#18191C" text-anchor="middle">
                <line x1="0" y1="-4" x2="0" y2="-48" stroke="#18191C" stroke-width="3.5"/>
                <line x1="5" y1="-4" x2="5" y2="-48" stroke="#18191C" stroke-width="3.5"/>
                <line x1="-18" y1="8" x2="-60" y2="34" stroke="#18191C" stroke-width="3.5"/>
                <line x1="18" y1="8" x2="60" y2="34" stroke="#18191C" stroke-width="3.5"/>
                <circle cx="0" cy="-2" r="18" fill="#FAF8F3"/><text x="0" y="7">Si</text>
                <text x="2" y="-58" fill="#C8231B">O</text>
                <text x="-80" y="46" fill="#C8231B">O⁻</text>
                <text x="80" y="46" fill="#C8231B">O⁻</text>
                <text x="-126" y="46" font-size="19" fill="#1B4E9B">Na⁺</text>
                <text x="126" y="46" font-size="19" fill="#1B4E9B">Na⁺</text>
              </g>
            </svg>
            <ul>
              <li>按氧化态、配位数与价电子数自动成键</li>
              <li>杜绝多原子含氧酸根退化为散装孤立原子</li>
              <li>自动过滤原子编号 ≤ 0 的亚原子粒子孤对电子</li>
              <li>所有线条统一 2px，支持全局倍率微调</li>
            </ul>
          </div>
        </div>`
      );
    }

    if (recipe === 'quantum_scc_eht') {
      return shell(
        'RUST QUANTUM ENGINE · 纯 RUST 量子引擎', v,
        'SCC-EHT 全价电子求解与 Wiberg 键级标定',
        '彻底迁移核心计算至 crates/chem-core，为分子轨道、前线轨道与反应活性提供物理基准',
        `<div class="grid-2">
          <div class="card blue">
            <h2>求解管线与基组覆盖</h2>
            <div class="code-box">
1. 构建全价电子 Overlap 矩阵 S &amp; Hamiltonian H<br>
2. 覆盖主族 s/p + 过渡金属 3d / 4d / 5d 轨道<br>
3. 对角化广义本征方程  H · C = S · C · ε<br>
4. 自洽电荷迭代 (SCC) 收敛原子净电荷 qᵢ<br>
5. 导出 Mulliken / Löwdin 电荷、Fukui 函数与 Wiberg 键级
            </div>
            <ul style="margin-top:8px;">
              <li>与前端 3D 轨道等值面与课本式能级阶梯直连</li>
              <li>Klopman-Salem 方程驱动亲核/亲电配对</li>
              <li>零外部云 API 依赖，毫秒级本地完成</li>
            </ul>
          </div>
          <div class="card accent">
            <h2>典型共价键 Wiberg 键级实测校验</h2>
            <div style="display:flex;flex-direction:column;gap:24px;margin-top:14px;">
              <div class="bar-row"><div class="bar-head"><span>C–C 单键（乙烷）</span><span style="font-family:'Sarasa Mono SC',monospace;">1.03</span></div><div class="bar-track"><div class="bar-fill" style="width:34.3%;background:#1B4E9B;"></div></div></div>
              <div class="bar-row"><div class="bar-head"><span>C⋯C 芳香键（苯）</span><span style="font-family:'Sarasa Mono SC',monospace;">1.44</span></div><div class="bar-track"><div class="bar-fill" style="width:48.0%;background:#B86E14;"></div></div></div>
              <div class="bar-row"><div class="bar-head"><span>C=C 双键（乙烯）</span><span style="font-family:'Sarasa Mono SC',monospace;">2.02</span></div><div class="bar-track"><div class="bar-fill" style="width:67.3%;background:#1E6F4E;"></div></div></div>
              <div class="bar-row"><div class="bar-head"><span>C≡C 三键（乙炔）</span><span style="font-family:'Sarasa Mono SC',monospace;">2.87</span></div><div class="bar-track"><div class="bar-fill" style="width:95.7%;background:#C8231B;"></div></div></div>
            </div>
            <p style="margin-top:auto;font-size:18px;color:var(--muted);">* 全部数值由纯 Rust 单元测试实时回归核验（99/99 PASS）。</p>
          </div>
        </div>`
      );
    }

    if (recipe === 'benchmarks_v150') {
      return shell(
        'VERIFIED BENCHMARKS · 实测基准', v,
        '三大自动化基准回归与 Rust 参考数据表',
        '拒绝针对单一反应打补丁，用通用物理化学规则与独立分布外测试集检验泛化能力',
        `<div class="grid-3" style="margin-bottom:26px;">
          <div class="card accent">
            <div class="stat-label">教材方程基准 BENCH_PDF（121 题）</div>
            <div class="stat-big accent">${esc(st.benchPdfAfter || '97.5%')}</div>
            <div style="font-size:20px;color:var(--green);font-family:'Sarasa Mono SC',monospace;">较重构前 81.8% 提升 +15.7%（118/121）</div>
            <p style="font-size:18px;">10 个教材章节中 8 章达到 100.0% 满分。</p>
          </div>
          <div class="card green">
            <div class="stat-label">核心回归 BENCH_V140（92 题）</div>
            <div class="stat-big green">${esc(st.benchV140 || '100.0%')}</div>
            <div style="font-size:20px;color:var(--ink);font-family:'Sarasa Mono SC',monospace;">92 / 92 · 错题 0</div>
            <p style="font-size:18px;">有机、无机、配位与氧化还原全面守恒。</p>
          </div>
          <div class="card blue">
            <div class="stat-label">综合泛化 BENCH_V150（129 题）</div>
            <div class="stat-big blue">${esc(st.benchV150 || '95.3%')}</div>
            <div style="font-size:20px;color:var(--ink);font-family:'Sarasa Mono SC',monospace;">FPR = 0 · ECE = 0.0198</div>
            <p style="font-size:18px;">dev 96.9% · frozen-OOD 分布外 93.8%。</p>
          </div>
        </div>
        <div class="card" style="flex:1;">
          <h2>v1.5.0 新增纯 Rust 权威参考数据库（reference_db.rs）</h2>
          <div class="grid-4" style="margin-top:10px;">
            <div style="background:var(--surface-alt);padding:22px;border-radius:8px;border:1px solid var(--border);"><div class="stat-big" style="font-size:40px;color:var(--blue);">83</div><div class="stat-label">标准电极电势 E°</div></div>
            <div style="background:var(--surface-alt);padding:22px;border-radius:8px;border:1px solid var(--border);"><div class="stat-big" style="font-size:40px;color:var(--accent);">57</div><div class="stat-label">GHS 危险与安全提示</div></div>
            <div style="background:var(--surface-alt);padding:22px;border-radius:8px;border:1px solid var(--border);"><div class="stat-big" style="font-size:40px;color:var(--amber);">48</div><div class="stat-label">难溶盐溶度积 Ksp</div></div>
            <div style="background:var(--surface-alt);padding:22px;border-radius:8px;border:1px solid var(--border);"><div class="stat-big" style="font-size:40px;color:var(--green);">40</div><div class="stat-label">酸碱电离常数 pKa</div></div>
          </div>
          <p style="margin-top:18px;">另有 TS 端回归测试 <b>207 / 207 PASS</b>、236 例零查表物态准确率 <b>93.2%</b>、EN 语言实机 DOM 审计 <b>0 泄露</b>。</p>
        </div>`
      );
    }

    if (recipe === 'outro_links') {
      return shell(
        'OPEN SOURCE & SAFETY · 获取与声明', v,
        '立即体验 Carbene · 欢迎加入开源共建',
        '感谢观看本期完整实机指南！所有链接与版本校验均已在仓库公开',
        `<div class="grid-2">
          <div class="card accent" style="justify-content:center;gap:24px;">
            <div style="display:flex;align-items:center;gap:20px;">
              ${carbeneSvg(78)}
              <div>
                <h2 style="font-size:38px;">Carbene v${esc(v)}</h2>
                <p style="font-size:20px;color:var(--muted);">AGPL-3.0 · 本地优先 · 永久免费开源</p>
              </div>
            </div>
            <div class="code-box" style="font-size:22px;">
Web Demo : ${esc(proj.webUrl)}<br>
GitHub   : ${esc(proj.repoUrl)}<br>
Releases : Windows / macOS / Linux / Android
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap;">
              <span class="chip">Lite 16</span>
              <span class="chip">Standard 24</span>
              <span class="chip">Extended 32</span>
              <span class="chip">SECURITY 自动同步</span>
            </div>
          </div>
          <div class="card blue" style="justify-content:center;gap:20px;">
            <h2>实验安全与使用说明</h2>
            <ul>
              <li>全部模拟推演、热力学估算与危险性提示仅供学习探索与实验前初步辅助参考</li>
              <li>涉及强氧化剂、有毒气体、剧烈放热或放射源时，必须以权威文献、SDS 与专业指导为准</li>
              <li>在发现计算偏差或渲染问题时，欢迎携带复现步骤前往 GitHub 提交 Issue 或 PR</li>
              <li>本视频由可复用声明式模板 scripts/feature_video/ 生成，后续新版本可一键重录</li>
            </ul>
          </div>
        </div>`
      );
    }

    return shell('FEATURE PLATE', v, recipe, 'Reusable diagram plate', '');
  }

  function renderCover(aspect, proj, posters = []) {
    const is43 = aspect === '4x3';
    const v = proj.version || '1.5.0';
    const pills = ['56.7 万离线物质', '纯 Rust 量子引擎', 'ADCR & 水相 GEM', '30+ 分钟实机演示'];
    const thumbs = posters.slice(0, is43 ? 4 : 6);
    const cols = 2;
    return `<div class="cover" style="padding:${is43 ? '52px 58px' : '56px 76px'};">
      <div class="cover-stripe"></div>
      <div class="cover-stripe-r"></div>
      <div style="display:flex;align-items:center;justify-content:space-between;z-index:2;">
        <div style="display:flex;align-items:center;gap:16px;">
          ${carbeneSvg(is43 ? 58 : 66)}
          <span style="font-family:'Sarasa Mono SC',monospace;font-size:${is43 ? 22 : 24}px;color:var(--accent);font-weight:700;">CARBENE v${esc(v)} · FULL FEATURE GUIDE</span>
        </div>
        <span class="chip" style="font-size:${is43 ? 18 : 20}px;padding:8px 18px;">开源免费 · 全离线可用</span>
      </div>

      <div style="display:grid;grid-template-columns:${is43 ? '1.08fr 0.92fr' : '1.04fr 1fr'};gap:${is43 ? 34 : 46}px;align-items:center;z-index:2;flex:1;margin:28px 0;">
        <div style="display:flex;flex-direction:column;gap:22px;">
          <div style="font-family:'Sarasa UI SC SemiBold',sans-serif;font-size:${is43 ? 62 : 76}px;line-height:1.12;color:var(--ink);">
            屏幕里的<br><span style="color:var(--accent);">本地化学实验室</span>
          </div>
          <div style="font-size:${is43 ? 24 : 28}px;line-height:1.45;color:var(--muted);">
            全功能实机深度指南：2D/3D、广义 Clar、量子 MO、反应推演、宏观实验与核化学
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:6px;">
            ${pills.map((p, i) => `<span class="chip" style="font-size:${is43 ? 18 : 20}px;padding:9px 16px;background:${i === 0 ? '#18191C' : '#FFFFFF'};color:${i === 0 ? '#FFFFFF' : '#18191C'};border-color:${i === 0 ? '#18191C' : '#CFC8BA'};">${esc(p)}</span>`).join('')}
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:14px;">
          ${thumbs.map((url) => `<div style="background:#FFF;border:2px solid #CFC8BA;border-radius:10px;padding:5px;box-shadow:0 10px 24px rgba(24,25,28,0.08);aspect-ratio:16/9;overflow:hidden;">
            <img src="${url}" style="width:100%;height:100%;object-fit:cover;border-radius:6px;display:block;" onerror="this.style.display='none'"/>
          </div>`).join('')}
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;border-top:2px solid var(--border);padding-top:18px;z-index:2;font-family:'Sarasa Mono SC',monospace;font-size:${is43 ? 18 : 20}px;color:var(--muted);">
        <span>Windows · macOS · Linux · Android · Web Demo</span>
        <span style="color:var(--blue);font-weight:700;">carbene.pages.dev  |  github.com/Moscenk/Carbene</span>
      </div>
    </div>`;
  }

  window.__renderPlate = async (recipe, proj, posters = []) => {
    root.innerHTML = renderPlate(recipe, proj, posters);
    await document.fonts.ready;
    return true;
  };
  window.__renderCover = async (aspect, proj, posters = []) => {
    root.innerHTML = renderCover(aspect, proj, posters);
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; })));
    return true;
  };
  window.__plateReady = true;
})();
