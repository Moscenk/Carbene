/**
 * Carbene v1.6.2 Architecture, UI Hygiene, Dash Unity, Superatom & Stoichiometry Regression Suite
 */
import fs from 'node:fs';
import path from 'node:path';
import { ensureChemCoreWasm, evaluateSulfurKineticGateWasmSync, parseSmilesWasmSync, solvePositiveStoichBalanceWasmSync } from '../../src/kernel/chemCoreWasm';
import { SUPERATOM_CATALOG, SUPERATOM_CATEGORY_ORDER } from '../../src/editor2d/superatomDisplay';
import { THEME_PRESETS } from '../../src/theme/themes';

const root = path.resolve(process.cwd());
const results: Array<{ name: string; ok: boolean; detail: string }> = [];

function check(name: string, fn: () => string) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail });
    console.log(`PASS  ${name} :: ${detail}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, detail });
    console.error(`FAIL  ${name} :: ${detail}`);
  }
}

async function main() {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error('WASM failed to initialize');

  // 1. Canvas zoom cap 1000%
  check('v1.6.2: 画布缩放上限放宽至 1000% (10.0)', () => {
    const canvasSrc = fs.readFileSync(path.join(root, 'src/canvas/InfiniteCanvas.tsx'), 'utf8');
    if (!canvasSrc.includes('10.0') && !canvasSrc.includes('Math.min(10')) {
      throw new Error('Expected zoom cap 10.0 (1000%) in InfiniteCanvas.tsx');
    }
    return 'zoom cap 1000% present';
  });

  // 2. Pure 0.10 L̄ dash rule (no baseStroke * 1.5 clamp) + Clar arrow & LP stroke scaling
  check('v1.6.2: 统一 0.10 L̄ 虚线无 1.5*baseStroke 下限 + Clar 箭头/孤对电子随粗细缩放', () => {
    const svgSrc = fs.readFileSync(path.join(root, 'src/editor2d/MoleculeSvg.tsx'), 'utf8');
    if (svgSrc.includes('baseStroke * 1.5')) {
      throw new Error('Obsolete baseStroke * 1.5 clamp still present in MoleculeSvg.tsx');
    }
    if (!svgSrc.includes('const dashUnitPx = 0.1 * avgDisplayBondLen;')) {
      throw new Error('Expected pure 0.1 * avgDisplayBondLen dash unit in MoleculeSvg.tsx');
    }
    if (!svgSrc.includes('lpDotR') || !svgSrc.includes('lpStrokeScale')) {
      throw new Error('Expected lone-pair radius linked to stroke scale');
    }
    return 'dash=0.10L̄ pure | LP scaled';
  });

  // 3. Lemon Yellow #FACC15 semantic warning token
  check('v1.6.2: 警示/宏观提醒语义色为柠檬黄 #FACC15', () => {
    const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
    if (!css.toLowerCase().includes('--cb-sem-macro: #facc15')) {
      throw new Error('Expected --cb-sem-macro: #facc15 in src/index.css');
    }
    const lightPreset = THEME_PRESETS.find((t) => !t.isDark);
    if (!lightPreset) throw new Error('No light theme preset found');
    return `css=#facc15 | presets=${THEME_PRESETS.length}`;
  });

  // 4. Superatom 70 catalog (50 core + 20 advanced), GR-2.3.3 mirroring, Ts* footnote without /铟
  check('v1.6.2: 70 种超原子缩写（50 核心 + 20 进阶）与 Ts* 元素撞车防呆', () => {
    const core = SUPERATOM_CATALOG.filter((x) => x.tier === 'core');
    const adv = SUPERATOM_CATALOG.filter((x) => x.tier === 'advanced');
    if (SUPERATOM_CATALOG.length < 70 || core.length < 50 || adv.length < 20) {
      throw new Error(`Expected >=70 (50 core + 20 adv), got total=${SUPERATOM_CATALOG.length} core=${core.length} adv=${adv.length}`);
    }
    if (SUPERATOM_CATEGORY_ORDER.length < 4) throw new Error('Expected categorized superatom order');
    const ots = SUPERATOM_CATALOG.find((x) => x.abbr === 'OTs');
    const oms = SUPERATOM_CATALOG.find((x) => x.abbr === 'OMs');
    const ts = SUPERATOM_CATALOG.find((x) => x.abbr === 'Ts');
    const mes = SUPERATOM_CATALOG.find((x) => x.abbr === 'Mes');
    if (!ots || !oms || !ts?.elementCollision || !mes) {
      throw new Error(`Missing required entries: OTs=${Boolean(ots)} OMs=${Boolean(oms)} Ts*=${ts?.elementCollision} Mes=${Boolean(mes)}`);
    }
    const ome = SUPERATOM_CATALOG.find((x) => x.abbr === 'OMe');
    const no2 = SUPERATOM_CATALOG.find((x) => x.abbr === 'NO2');
    if (!ome?.leftLabel.includes('MeO') || !no2?.leftLabel.includes('O₂N')) {
      throw new Error(`GR-2.3.3 leftLabel mismatch: OMe=${ome?.leftLabel} NO2=${no2?.leftLabel}`);
    }
    const canvasTab = fs.readFileSync(path.join(root, 'src/ui/settings/CanvasTab.tsx'), 'utf8');
    if (canvasTab.includes('/铟')) throw new Error('Footnote must not mention /铟');
    if (!canvasTab.includes('Tennessine') || !canvasTab.includes('鿬')) {
      throw new Error('Footnote must mention Tennessine / 鿬 (Ts)');
    }
    return `total=${SUPERATOM_CATALOG.length} core=${core.length} adv=${adv.length}`;
  });

  // 5. Settings & Console UI Hygiene Guards (user request)
  check('v1.6.2: 设置页与控制台整洁规范（无冗余滑块/错位组件/挤压同行/多余文案）', () => {
    const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
    if (!/input\[type='range'\][\s\S]{0,120}margin:\s*0;/.test(css)) {
      throw new Error('input[type=range] must explicitly set margin: 0 for exact thumb-to-tick alignment');
    }
    const canvasTab = fs.readFileSync(path.join(root, 'src/ui/settings/CanvasTab.tsx'), 'utf8');
    const computeTab = fs.readFileSync(path.join(root, 'src/ui/settings/ComputeTab.tsx'), 'utf8');
    const systemTab = fs.readFileSync(path.join(root, 'src/ui/settings/SystemTab.tsx'), 'utf8');
    const palette = fs.readFileSync(path.join(root, 'src/ui/CommandPalette.tsx'), 'utf8');

    if (canvasTab.includes("AROMATICITY_STYLE_ORDER.indexOf(aromaticityDisplayStyle)")) {
      throw new Error('Redundant aromaticity range slider must stay removed from CanvasTab.tsx');
    }
    if (canvasTab.includes('RuntimeCapabilityCard')) {
      throw new Error('RuntimeCapabilityCard belongs in SystemTab.tsx, not CanvasTab.tsx');
    }
    if (!systemTab.includes('RuntimeCapabilityCard')) {
      throw new Error('SystemTab.tsx must render RuntimeCapabilityCard');
    }
    if (canvasTab.includes('HalfLifeThresholdSetting')) {
      throw new Error('HalfLifeThresholdSetting belongs in ComputeTab.tsx, not CanvasTab.tsx');
    }
    if (!computeTab.includes('HalfLifeThresholdSetting')) {
      throw new Error('ComputeTab.tsx must render HalfLifeThresholdSetting');
    }
    const allTabs = canvasTab + computeTab + systemTab;
    const autoOptToggleCount = (allTabs.match(/!computeSettings\.autoOptimizeOnCanvasUpdate/g) ?? []).length;
    if (autoOptToggleCount !== 1) {
      throw new Error(`autoOptimizeOnCanvasUpdate toggle must appear exactly once across settings tabs, found ${autoOptToggleCount}`);
    }
    if (/grid grid-cols-2[^>]*>[\s\S]{0,200}optTimeoutSecs/.test(computeTab)) {
      throw new Error('optTimeoutSecs and pathTimeoutSecs must not be cramped into a single grid-cols-2 row');
    }
    if (palette.includes('统一工作区') || palette.includes('无模式隔离')) {
      throw new Error('Obsolete console tagline must stay removed from CommandPalette.tsx');
    }
    return 'sliders aligned | zero duplicates | clean tab placement | console trimmed';
  });

  // 6. Positive-integer stoichiometry linear solver (2:1 thiophene, 3:1 benzene)
  check('v1.6.2: 正整数计量守恒求解（2 C₂H₂ + S → C₄H₄S；3 C₂H₂ → C₆H₆）', () => {
    const c2h2 = parseSmilesWasmSync('C#C', 'c2h2', false)!;
    const s = parseSmilesWasmSync('[S]', 's', false)!;
    const thio = parseSmilesWasmSync('c1ccsc1', 'thio', false)!;
    const benz = parseSmilesWasmSync('c1ccccc1', 'benz', false)!;
    const r1 = solvePositiveStoichBalanceWasmSync([c2h2, s], [thio], 8);
    if (!r1?.balanced || r1.rCoeffs[0] !== 2 || r1.rCoeffs[1] !== 1 || r1.pCoeffs[0] !== 1) {
      throw new Error(`Thiophene stoich failed: ${JSON.stringify(r1)}`);
    }
    const r2 = solvePositiveStoichBalanceWasmSync([c2h2], [benz], 8);
    if (!r2?.balanced || r2.rCoeffs[0] !== 3 || r2.pCoeffs[0] !== 1) {
      throw new Error(`Benzene trimer stoich failed: ${JSON.stringify(r2)}`);
    }
    return `thiophene=${r1.rCoeffs.join(':')}:${r1.pCoeffs.join(':')} | benzene=${r2.rCoeffs.join(':')}:${r2.pCoeffs.join(':')}`;
  });

  // 7. Sulfur Layer 0 kinetic inertness gate across regimes
  check('v1.6.2: 单质硫 Layer 0 动力学惰性门控与高温/超碱激活分流', () => {
    const c2h2 = parseSmilesWasmSync('C#C', 'g-c2h2', false)!;
    const s = parseSmilesWasmSync('[S]', 'g-s', false)!;
    const amb = evaluateSulfurKineticGateWasmSync([c2h2, s], 'neat', 298.15);
    const hot = evaluateSulfurKineticGateWasmSync([c2h2, s], 'neat', 723.15);
    const pyr = evaluateSulfurKineticGateWasmSync([c2h2, s], 'neat', 1050.0);
    if (!amb?.inertBlocked) throw new Error(`Ambient S+C2H2 must be inertBlocked, got ${JSON.stringify(amb)}`);
    if (hot?.inertBlocked || hot?.regime !== 'thermal_thiophene') {
      throw new Error(`450C S+C2H2 expected thermal_thiophene, got ${JSON.stringify(hot)}`);
    }
    if (pyr?.inertBlocked || pyr?.regime !== 'thermal_pyrolysis') {
      throw new Error(`777C S+C2H2 expected thermal_pyrolysis, got ${JSON.stringify(pyr)}`);
    }
    return `amb=blocked | 450C=${hot.regime} | 777C=${pyr.regime}`;
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nV162_ARCH_SUITE: ${results.length - failed.length}/${results.length} PASS`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
