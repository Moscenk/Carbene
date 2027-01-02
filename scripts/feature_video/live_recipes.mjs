/**
 * Declarative real-UI interactive recipes for Carbene feature guide videos.
 * Every recipe operates on the live built `dist/` bundle via RecSession (CDP).
 * Zero forbidden style words anywhere.
 */

const HEADER = `document.querySelector('header')`;
const DIALOG = `document.querySelector('[role="dialog"]')`;
const MAIN = `document.querySelector('main') || document.body`;
const ASIDE = `aside`;

async function ensureCanvasClean(rec, baseUrl) {
  await rec.closeModals();
  await rec.cdp.evalVal(`(() => {
    try { localStorage.setItem('carbene_name_display_locale', 'zh'); } catch {}
  })()`);
  await rec.clickText('新建', { scope: HEADER, glideSec: 0.35, waitAfterSec: 0.45 });
  await rec.cdp.evalVal(`(() => {
    const dlg = document.querySelector('[role="dialog"]');
    if (!dlg) return;
    const btn = Array.from(dlg.querySelectorAll('button')).find(b => /空白画布|新建画布|确认/.test((b.textContent || '')));
    if (btn) btn.click();
  })()`);
  await rec.hold(0.6, 2);
}

async function addSubstanceByTopSearch(rec, query, { pickFirst = true, waitSec = 0.7 } = {}) {
  const finder = `return document.querySelector('header input[type="text"], header input[type="search"], header input:not([type="checkbox"]):not([type="file"])')`;
  const ok = await rec.typeInto(finder, query, { glideSec: 0.42, clear: true });
  if (!ok) return false;
  await rec.hold(waitSec, 2);
  if (pickFirst) {
    let picked = { ok: false };
    const t0 = Date.now();
    while (Date.now() - t0 < 2200) {
      picked = await rec.cdp.evalVal(`(() => {
        const rows = Array.from(document.querySelectorAll('[role="listbox"] [role="option"], body div.cursor-pointer'));
        const q = ${JSON.stringify(query)};
        const row = rows.find(el => {
          const r = el.getBoundingClientRect();
          if (r.height < 20 || r.height > 92 || r.width < 120) return false;
          return (el.textContent || '').includes(q);
        }) || rows.find(el => {
          const r = el.getBoundingClientRect();
          return r.top > 38 && r.top < 520 && r.height >= 22 && r.height <= 92 && r.width >= 120;
        });
        if (!row) return { ok: false };
        const r = row.getBoundingClientRect();
        window.__cbPulseAt?.(Math.round(r.left + r.width * 0.35), Math.round(r.top + r.height / 2));
        row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        return { ok: true };
      })()`);
      if (picked?.ok) break;
      await new Promise((r) => setTimeout(r, 120));
    }
    if (!picked?.ok) {
      await rec.pressKey('Enter', 'Enter', 13);
    }
    await rec.hold(0.65, 2);
  }
  await rec.cdp.evalVal(`(() => {
    const inp = document.querySelector('header input[type="text"], header input[type="search"], header input:not([type="checkbox"]):not([type="file"])');
    if (inp) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inp, '');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.blur();
    }
    document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  })()`);
  await rec.hold(0.25, 1);
  return true;
}

async function clickFirstCanvasCard(rec, { dblclick = false, holdSec = 0.5 } = {}) {
  const ok = await rec.clickFn(`
    const cards = Array.from(document.querySelectorAll('[data-node-id], .cb-node-card, main > div > div > div'))
      .filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 120 && r.width < 680 && r.height > 100 && r.height < 640 && r.top > 60 && r.left > 20;
      });
    return cards[0] || null;
  `, { glideSec: 0.45, waitAfterSec: holdSec, dblclick });
  return ok;
}

async function selectAllCanvasCards(rec) {
  await rec.cdp.evalVal(`(() => {
    const checks = Array.from(document.querySelectorAll('main input[type="checkbox"], [data-node-id] button')).filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 10 && r.width < 32 && r.height > 10 && r.height < 32 && r.top > 60;
    });
    for (const c of checks) {
      if (c.tagName === 'INPUT' && !c.checked) c.click();
    }
  })()`);
  await rec.hold(0.35, 1);
}

async function spreadHold(rec, steps) {
  for (const fn of steps) {
    if (rec.remainingFrames <= 12) break;
    await fn();
  }
  await rec.padToEnd();
}

export const LIVE_RECIPES = {
  // === Ch 0: Overview ===
  async live_panorama(rec, { baseUrl }) {
    await rec.resetCleanState(baseUrl);
    await rec.hold(4.5, 4);
    await rec.glideTo(120, 26, 0.9);
    await rec.hold(2.5, 2);
    await rec.glideTo(820, 26, 1.0);
    await rec.hold(3.0, 2);
    await rec.glideTo(1480, 26, 0.9);
    await rec.hold(3.0, 2);
    await rec.glideTo(1820, 26, 0.8);
    await rec.hold(3.0, 2);
    await rec.clickTitle('多栏', { glideSec: 0.6, waitAfterSec: 1.0 });
    await rec.hold(5.0, 4);
    await rec.clickText('视图', { scope: 'aside', glideSec: 0.55, waitAfterSec: 1.0 });
    await rec.hold(5.0, 4);
    await rec.clickText('组件', { scope: HEADER, exact: true, glideSec: 0.55, waitAfterSec: 0.8 });
    await rec.hold(4.0, 3);
    await rec.pressEscape(0.4);
    await rec.glideTo(960, 540, 0.9);
    await rec.hold(8.0, 5);
  },

  // === Ch 1: Workspace & i18n ===
  async live_dock_layouts(rec) {
    await spreadHold(rec, [
      async () => { await rec.hold(3.5, 3); },
      async () => { await rec.clickTitle('全屏', { glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(5.5, 4); },
      async () => { await rec.clickTitle('单栏', { glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(6.5, 4); },
      async () => { await rec.clickTitle('多栏', { glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(6.5, 4); },
      async () => { await rec.clickText('组件', { scope: HEADER, exact: true, glideSec: 0.55, waitAfterSec: 0.9 }); await rec.hold(7.0, 4); },
      async () => { await rec.clickText('重置布局', { scope: 'document', glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(4.0, 3); },
      async () => { await rec.pressEscape(0.4); await rec.glideTo(900, 520, 0.8); await rec.hold(6.0, 4); },
    ]);
  },

  async live_favorites_palette(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('收藏夹', { scope: HEADER, glideSec: 0.55, waitAfterSec: 0.9 }); await rec.hold(10.0, 5); },
      async () => { await rec.pressEscape(0.4); await rec.hold(2.5, 2); },
      async () => {
        await rec.clickText('控制台', { scope: HEADER, glideSec: 0.55, waitAfterSec: 0.9 });
        await rec.showKey('Ctrl + K', 2.2);
        await rec.hold(6.5, 4);
      },
      async () => {
        const finder = `return document.querySelector('[role="dialog"] input, input[placeholder*="搜索"], input[placeholder*="命令"]')`;
        await rec.typeInto(finder, '周期表', { glideSec: 0.45 });
        await rec.hold(5.0, 3);
        await rec.pressEscape(0.4);
      },
      async () => {
        await rec.clickTitle('状态', { scope: HEADER, glideSec: 0.55, waitAfterSec: 0.9 });
        await rec.hold(7.5, 4);
        await rec.pressEscape(0.4);
      },
      async () => { await rec.hold(5.0, 3); },
    ]);
  },

  async live_settings_i18n(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('设置', { scope: HEADER, exact: true, glideSec: 0.55, waitAfterSec: 0.9 }); await rec.hold(5.5, 4); },
      async () => {
        await rec.clickText('显示', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.7 });
        await rec.hold(4.5, 3);
      },
      async () => {
        await rec.clickText('计算', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.7 });
        await rec.hold(4.5, 3);
      },
      async () => {
        await rec.clickText('布局', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.7 });
        await rec.hold(4.5, 3);
      },
      async () => {
        await rec.clickText('English', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.4 });
        await rec.hold(7.0, 4);
        await rec.pressEscape(0.4);
      },
      async () => {
        // Show EN toolbar & toolbox cleanly
        await rec.clickText('Toolbox', { scope: HEADER, glideSec: 0.55, waitAfterSec: 0.9 });
        await rec.hold(6.5, 4);
        await rec.pressEscape(0.4);
      },
      async () => {
        // Switch back to ZH
        await rec.clickText('Settings', { scope: HEADER, glideSec: 0.55, waitAfterSec: 0.9 });
        await rec.clickText('中文', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 1.0 });
        await rec.hold(4.5, 3);
        await rec.pressEscape(0.4);
      },
    ]);
  },

  async live_theme_switcher(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('设置', { scope: HEADER, exact: true, glideSec: 0.55, waitAfterSec: 0.8 }); await rec.hold(3.0, 2); },
      async () => {
        await rec.clickText('外观', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.7 });
        await rec.hold(3.5, 2);
      },
      async () => {
        await rec.clickText('深色', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.1 });
        await rec.hold(6.0, 4);
        await rec.pressEscape(0.4);
        await rec.hold(6.5, 4);
      },
      async () => {
        await rec.clickText('设置', { scope: HEADER, exact: true, glideSec: 0.55, waitAfterSec: 0.8 });
        await rec.clickText('外观', { scope: DIALOG, glideSec: 0.45, waitAfterSec: 0.6 });
        await rec.clickText('浅色', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 1.0 });
        await rec.pressEscape(0.4);
        await rec.hold(5.5, 4);
      },
      async () => {
        await rec.showKey('滚轮缩放 · 空格平移', 2.0);
        await rec.glideTo(640, 420, 1.1);
        await rec.glideTo(1260, 580, 1.1);
        await rec.hold(4.5, 3);
      },
    ]);
  },

  // === Ch 2: 567k Substance Library ===
  async live_top_search(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '阿司匹林', { pickFirst: false, waitSec: 3.5 }); },
      async () => { await rec.hold(4.5, 3); },
      async () => { await addSubstanceByTopSearch(rec, '咖啡因', { pickFirst: true, waitSec: 2.0 }); },
      async () => { await rec.hold(5.5, 3); },
      async () => { await addSubstanceByTopSearch(rec, 'CH2=CH-CH=CH-CH=O', { pickFirst: true, waitSec: 2.4 }); },
      async () => { await rec.hold(7.0, 4); },
      async () => { await addSubstanceByTopSearch(rec, 'CC(=O)Oc1ccccc1C(=O)O', { pickFirst: true, waitSec: 2.0 }); },
      async () => { await rec.hold(6.0, 3); },
    ]);
  },

  async live_quick_add(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('添加物质', { scope: 'document', glideSec: 0.55, waitAfterSec: 0.9 }); await rec.hold(5.5, 4); },
      async () => {
        const finder = `return document.querySelector('[role="dialog"] input[type="text"], [role="dialog"] input:not([type="checkbox"])')`;
        await rec.typeInto(finder, '浓硝酸', { glideSec: 0.45 });
        await rec.hold(6.0, 4);
      },
      async () => {
        const finder = `return document.querySelector('[role="dialog"] input[type="text"], [role="dialog"] input:not([type="checkbox"])')`;
        await rec.typeInto(finder, '氢氧化亚铁', { glideSec: 0.45 });
        await rec.hold(5.5, 4);
      },
      async () => {
        await rec.clickText('多肽', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.9 });
        await rec.hold(5.5, 3);
      },
      async () => {
        await rec.clickText('模板', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.9 });
        await rec.hold(5.5, 3);
      },
      async () => { await rec.pressEscape(0.4); await rec.hold(4.0, 3); },
    ]);
  },

  async live_encyclopedia_atlas(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('百科图谱', { scope: 'document', glideSec: 0.6, waitAfterSec: 1.0 }); await rec.hold(6.0, 4); },
      async () => {
        const finder = `return document.querySelector('[role="dialog"] input[type="text"], [role="dialog"] input')`;
        await rec.typeInto(finder, '萘', { glideSec: 0.45 });
        await rec.hold(6.0, 4);
      },
      async () => {
        await rec.clickText('苯', { scope: DIALOG, glideSec: 0.45, waitAfterSec: 0.8 });
        await rec.hold(6.0, 4);
      },
      async () => {
        await rec.clickText('放入画布', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.9 });
        await rec.hold(5.5, 3);
      },
      async () => { await rec.pressEscape(0.4); await rec.hold(6.0, 4); },
    ]);
  },

  async live_batch_sdf(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('批量筛选表'); await rec.hold(6.5, 4); },
      async () => {
        await rec.clickText('示例', { scope: 'document', glideSec: 0.5, waitAfterSec: 1.0 });
        await rec.hold(8.0, 5);
      },
      async () => {
        await rec.clickText('Lipinski', { scope: 'document', glideSec: 0.5, waitAfterSec: 0.8 });
        await rec.hold(6.0, 4);
      },
      async () => {
        await rec.glideTo(1180, 720, 0.8);
        await rec.hold(7.0, 4);
        await rec.pressEscape(0.4);
      },
      async () => { await rec.hold(5.0, 3); },
    ]);
  },

  // === Ch 3: 2D Editor, Superatoms & Grand Clar ===
  async live_2d_editor(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '阿司匹林', { pickFirst: true, waitSec: 1.4 }); },
      async () => { await clickFirstCanvasCard(rec, { dblclick: true, holdSec: 1.2 }); await rec.hold(6.0, 4); },
      async () => { await rec.clickTitle('规范化', { glideSec: 0.55, waitAfterSec: 1.0 }); await rec.hold(4.5, 3); },
      async () => { await rec.clickTitle('补齐氢', { glideSec: 0.55, waitAfterSec: 1.0 }); await rec.hold(4.5, 3); },
      async () => { await rec.glideTo(720, 460, 0.8); await rec.hold(5.5, 4); },
      async () => { await rec.clickText('完成', { scope: 'document', glideSec: 0.55, waitAfterSec: 0.9 }); await rec.pressEscape(0.4); await rec.hold(5.0, 3); },
    ]);
  },

  async live_superatoms_v150(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '萘普生', { pickFirst: true, waitSec: 1.4 }); await rec.hold(3.5, 2); },
      async () => { await addSubstanceByTopSearch(rec, '浓硝酸', { pickFirst: true, waitSec: 1.4 }); await rec.hold(4.5, 3); },
      async () => {
        await rec.clickText('设置', { scope: HEADER, exact: true, glideSec: 0.5, waitAfterSec: 0.8 });
        await rec.clickText('显示', { scope: DIALOG, glideSec: 0.45, waitAfterSec: 0.7 });
        await rec.hold(7.5, 4);
        await rec.pressEscape(0.4);
      },
      async () => {
        // Click the + / - toggle near card formula
        await rec.clickTitle('展开', { scope: MAIN, glideSec: 0.55, waitAfterSec: 1.0 });
        await rec.hold(6.5, 4);
      },
      async () => {
        await rec.clickTitle('缩写', { scope: MAIN, glideSec: 0.55, waitAfterSec: 1.0 });
        await rec.hold(6.5, 4);
      },
    ]);
  },

  async live_grand_clar(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '荧蒽', { pickFirst: true, waitSec: 1.5 }); await rec.hold(4.5, 3); },
      async () => { await addSubstanceByTopSearch(rec, '薁', { pickFirst: true, waitSec: 1.5 }); await rec.hold(4.5, 3); },
      async () => { await addSubstanceByTopSearch(rec, 'BINAP', { pickFirst: true, waitSec: 1.8 }); await rec.hold(6.0, 4); },
      async () => {
        await rec.clickText('视图', { scope: 'aside', glideSec: 0.55, waitAfterSec: 0.9 });
        await rec.hold(7.5, 4);
      },
    ]);
  },

  // === Ch 4: 3D, Stereo & Spectroscopy ===
  async live_3d_viewer(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '咖啡因', { pickFirst: true, waitSec: 1.6 }); },
      async () => { await rec.clickTitle('多栏', { glideSec: 0.45, waitAfterSec: 0.9 }); },
      async () => { await rec.clickText('视图', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.2 }); await rec.hold(5.5, 4); },
      async () => { await rec.clickText('ESP', { scope: 'aside', glideSec: 0.55, waitAfterSec: 1.8 }); await rec.hold(7.5, 4); },
      async () => { await rec.clickText('棍状', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(4.5, 3); },
      async () => { await rec.clickText('球棍', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(6.5, 4); },
    ]);
  },

  async live_3d_builder_vib(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('视图', { scope: 'aside', glideSec: 0.45, waitAfterSec: 0.9 }); await rec.hold(4.0, 3); },
      async () => { await rec.clickText('几何数据', { scope: 'document', glideSec: 0.55, waitAfterSec: 1.1 }); await rec.hold(9.0, 5); },
      async () => { await rec.glideTo(720, 920, 0.8); await rec.hold(8.0, 4); },
      async () => { await rec.clickText('振动', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.2 }); await rec.hold(8.0, 5); },
    ]);
  },

  async live_stereo_props(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '六螺烯', { pickFirst: true, waitSec: 1.6 }); },
      async () => { await rec.clickText('立体', { scope: 'aside', glideSec: 0.55, waitAfterSec: 1.1 }); await rec.hold(10.0, 5); },
      async () => { await rec.clickText('物化', { scope: 'aside', glideSec: 0.55, waitAfterSec: 1.1 }); await rec.hold(12.0, 6); },
    ]);
  },

  async live_four_spectra(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('波谱', { scope: 'aside', glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(6.0, 4); },
      async () => { await rec.clickText('四谱总览', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(6.0, 4); },
      async () => { await rec.clickText('¹H NMR', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(5.5, 3); },
      async () => { await rec.clickText('IR 红外', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(5.5, 3); },
      async () => { await rec.clickText('HRMS', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(5.5, 3); },
    ]);
  },

  async live_isomer_explorer(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '溴苯', { pickFirst: true, waitSec: 1.5 }); },
      async () => { await rec.openToolbox('同分异构体展开'); await rec.hold(4.5, 3); },
      async () => { await rec.clickText('构造异构', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.4 }); await rec.hold(9.0, 5); },
      async () => { await rec.clickText('继续', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.4 }); await rec.hold(7.5, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(4.0, 3); },
    ]);
  },

  // === Ch 5: Quantum & FMO ===
  async live_mo_ladder(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '1,3-丁二烯', { pickFirst: true, waitSec: 1.5 }); },
      async () => { await rec.openToolbox('量子计算器'); await rec.hold(6.5, 4); },
      async () => { await rec.clickText('LUMO', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(7.5, 4); },
      async () => { await rec.clickText('HOMO', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(8.5, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(3.0, 2); },
    ]);
  },

  async live_quantum_lab(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('量子计算器'); await rec.hold(4.0, 3); },
      async () => { await rec.clickText('VSEPR', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.1 }); await rec.hold(7.0, 4); },
      async () => { await rec.clickText('氢轨道', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(7.5, 4); },
      async () => { await rec.clickText('CFT', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(8.0, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(3.5, 2); },
    ]);
  },

  async live_fmo_interaction(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '溴乙烷', { pickFirst: true, waitSec: 1.2 }); },
      async () => { await addSubstanceByTopSearch(rec, '氢氧化钠', { pickFirst: true, waitSec: 1.2 }); },
      async () => { await selectAllCanvasCards(rec); },
      async () => { await rec.clickText('自动推演', { scope: MAIN, glideSec: 0.55, waitAfterSec: 2.2 }); await rec.hold(5.0, 3); },
      async () => { await rec.clickText('前线轨道', { scope: 'document', glideSec: 0.55, waitAfterSec: 1.4 }); await rec.hold(12.0, 6); },
    ]);
  },

  // === Ch 6: Auto Reaction Engine & ADCR ===
  async live_organic_predict(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '溴乙烷', { pickFirst: true, waitSec: 1.2 }); },
      async () => { await addSubstanceByTopSearch(rec, '氢氧化钠', { pickFirst: true, waitSec: 1.2 }); },
      async () => { await selectAllCanvasCards(rec); },
      async () => { await rec.clickText('自动推演', { scope: MAIN, glideSec: 0.55, waitAfterSec: 2.4 }); await rec.hold(6.0, 4); },
      async () => { await rec.clickText('能垒曲线', { scope: 'document', glideSec: 0.5, waitAfterSec: 1.1 }); await rec.hold(7.0, 4); },
      async () => { await rec.clickText('动力学 ODE', { scope: 'document', glideSec: 0.5, waitAfterSec: 1.1 }); await rec.hold(7.0, 4); },
      async () => { await rec.clickText('视图', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.3 }); await rec.hold(8.0, 5); },
    ]);
  },

  async live_inorganic_gem(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '硅', { pickFirst: true, waitSec: 1.2 }); },
      async () => { await addSubstanceByTopSearch(rec, '氢氧化钠', { pickFirst: true, waitSec: 1.2 }); },
      async () => { await selectAllCanvasCards(rec); },
      async () => { await rec.clickText('自动推演', { scope: MAIN, glideSec: 0.55, waitAfterSec: 2.2 }); await rec.hold(11.0, 6); },
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '氢氧化亚铁', { pickFirst: true, waitSec: 1.2 }); },
      async () => { await addSubstanceByTopSearch(rec, '浓硝酸', { pickFirst: true, waitSec: 1.2 }); },
      async () => { await selectAllCanvasCards(rec); },
      async () => { await rec.clickText('自动推演', { scope: MAIN, glideSec: 0.55, waitAfterSec: 2.2 }); await rec.hold(11.0, 6); },
    ]);
  },

  async live_mixture_atlas(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('百科图谱', { scope: 'document', glideSec: 0.55, waitAfterSec: 0.9 }); await rec.hold(3.5, 2); },
      async () => { await rec.clickText('机理', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(6.5, 4); },
      async () => { await rec.clickText('弯箭头', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(6.5, 4); },
      async () => { await rec.clickText('下一步', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(6.0, 4); },
      async () => { await rec.clickText('下一步', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(6.0, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(4.0, 3); },
    ]);
  },

  async live_adcr_modal(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('ADCR 反应自动设计'); await rec.hold(6.0, 4); },
      async () => { await rec.clickText('探索', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 2.0 }); await rec.hold(11.0, 6); },
      async () => { await rec.glideTo(1060, 560, 0.8); await rec.hold(8.0, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(4.0, 3); },
    ]);
  },

  // === Ch 7: Macro Lab, Retrosynthesis & ELN ===
  async live_macro_lab(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('宏观实验模拟器'); await rec.hold(6.0, 4); },
      async () => { await rec.clickText('开始', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.4 }); await rec.captureAnimation(8.0, 5); },
      async () => { await rec.glideTo(1240, 460, 0.8); await rec.hold(7.5, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(4.0, 3); },
    ]);
  },

  async live_retrosynthesis(rec, { baseUrl }) {
    await spreadHold(rec, [
      async () => { await ensureCanvasClean(rec, baseUrl); },
      async () => { await addSubstanceByTopSearch(rec, '阿司匹林', { pickFirst: true, waitSec: 1.4 }); },
      async () => { await rec.openToolbox('逆合成规划器'); await rec.hold(5.0, 3); },
      async () => { await rec.clickText('规划', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.6 }); await rec.hold(10.0, 5); },
      async () => { await rec.glideTo(980, 520, 0.8); await rec.hold(7.0, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(3.5, 2); },
    ]);
  },

  async live_workbench_eln(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('称量与滴定'); await rec.hold(8.0, 5); },
      async () => { await rec.clickText('滴定', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.1 }); await rec.hold(9.0, 5); },
      async () => { await rec.clickText('ELN', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.0 }); await rec.hold(7.5, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(3.5, 2); },
    ]);
  },

  // === Ch 8: Nuclear, Periodic, Crystal/Phase, OCSR/Copilot ===
  async live_nuclear_lab(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('核化学实验室'); await rec.hold(6.5, 4); },
      async () => {
        await rec.clickText('Ir', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 1.1 });
        await rec.hold(7.0, 4);
      },
      async () => {
        await rec.clickText('核素图', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.2 });
        await rec.hold(7.5, 4);
      },
      async () => {
        await rec.clickText('放入画布', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 1.0 });
        await rec.hold(6.0, 4);
        await rec.pressEscape(0.4);
      },
      async () => { await rec.hold(5.0, 3); },
    ]);
  },

  async live_periodic_table(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('元素周期表'); await rec.hold(6.5, 4); },
      async () => { await rec.clickText('电负性', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.0 }); await rec.hold(6.5, 4); },
      async () => { await rec.clickText('电离能', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(6.0, 4); },
      async () => { await rec.clickText('Fe', { scope: DIALOG, exact: false, glideSec: 0.55, waitAfterSec: 0.9 }); await rec.hold(7.0, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(3.0, 2); },
    ]);
  },

  async live_crystal_phase(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('晶体学与 XRD'); await rec.hold(11.0, 6); await rec.pressEscape(0.4); },
      async () => { await rec.hold(1.5, 2); },
      async () => { await rec.openToolbox('热力学与相图'); await rec.hold(7.5, 4); },
      async () => { await rec.clickText('Pourbaix', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.1 }); await rec.hold(8.5, 5); await rec.pressEscape(0.4); },
      async () => { await rec.hold(3.0, 2); },
    ]);
  },

  async live_ocsr_copilot(rec) {
    await spreadHold(rec, [
      async () => { await rec.openToolbox('图片识图'); await rec.hold(8.0, 5); await rec.pressEscape(0.4); },
      async () => { await rec.clickTitle('多栏', { glideSec: 0.45, waitAfterSec: 0.9 }); },
      async () => { await rec.clickText('AI', { scope: 'aside', glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(7.5, 4); },
      async () => { await rec.clickText('草稿', { scope: 'aside', glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(6.0, 3); },
      async () => { await rec.clickText('任务', { scope: 'aside', glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(5.5, 3); },
      async () => { await rec.clickText('健康', { scope: 'aside', glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(7.5, 4); },
    ]);
  },

  // === Ch 9: Export & Local Engines ===
  async live_export_center(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('导出', { scope: HEADER, glideSec: 0.55, waitAfterSec: 0.9 }); await rec.hold(6.0, 4); },
      async () => { await rec.clickText('SVG', { scope: 'document', glideSec: 0.5, waitAfterSec: 1.0 }); await rec.hold(7.5, 4); },
      async () => { await rec.clickText('CDXML', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(6.5, 4); },
      async () => { await rec.clickText('chemfig', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(6.5, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(4.0, 3); },
    ]);
  },

  async live_local_engines(rec) {
    await spreadHold(rec, [
      async () => { await rec.clickText('设置', { scope: HEADER, exact: true, glideSec: 0.55, waitAfterSec: 0.9 }); await rec.hold(4.0, 3); },
      async () => { await rec.clickText('计算', { scope: DIALOG, glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(7.5, 4); },
      async () => { await rec.clickText('本地引擎', { scope: DIALOG, glideSec: 0.55, waitAfterSec: 1.2 }); await rec.hold(11.0, 6); },
      async () => { await rec.clickText('关于', { scope: 'document', glideSec: 0.5, waitAfterSec: 0.9 }); await rec.hold(6.5, 4); },
      async () => { await rec.pressEscape(0.4); await rec.hold(4.0, 3); },
    ]);
  },
};
