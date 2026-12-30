/**
 * Carbene v1.6.3 Architecture Upgrade & 5-Kernel Pure-Rust Migration Verification Suite
 */
import fs from 'node:fs';
import path from 'node:path';
import { initChemCoreWasmFromBytes, parseSmilesWasmSync } from '../../src/kernel/chemCoreWasm';
import {
  sandboxCheckEdgeConservationWasmSync,
  sandboxCheckSurfacePassivationWasmSync,
  sandboxNormalizeConditionsWasmSync,
  sandboxTryHaberBoschWasmSync,
  sandboxTryLewisAdductWasmSync,
  sandboxTryThiosulfinateWasmSync,
} from '../../src/kernel/sandboxCoreWasm';
import {
  stage2CalibrateConfidenceWasmSync,
  stage2CheckAtomBalanceWasmSync,
  stage2FormatGemEqWasmSync,
  stage2ValidateMlSmilesHardWasmSync,
} from '../../src/kernel/stage2ScorerWasm';
import { deduceGeneralInorganicAndOrganicRules } from '../../src/kernel/inorganicGeneralRules';
import { isPureNuclideOrParticleGraph } from '../../src/kernel/nuclearChemEngine';
import { recommendOptimalSolvent } from '../../src/kernel/propertyReactivityEngine';
import type { CanvasNode, ChemGraph } from '../../src/kernel/types';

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

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'wasm') continue;
      out.push(...walkFiles(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

function mkNode(id: string, title: string, smi: string): CanvasNode {
  const g = parseSmilesWasmSync(smi, id, false);
  if (!g) throw new Error(`Failed to parse SMILES ${smi} for ${title}`);
  return { id, title, x: 0, y: 0, notes: '', graph: g };
}

async function main() {
  const wasmBytes = fs.readFileSync(
    path.join(root, 'src/wasm/chem_core_wasm/chem_core_wasm_bg.wasm')
  );
  if (!initChemCoreWasmFromBytes(wasmBytes)) {
    throw new Error('Failed to initialize chem-core WASM from bytes');
  }

  // 1. Zero >3000 LOC TS kernel migration targets & TS:Rust ratio < 0.65:1
  check('v1.6.3: 零 >3000 行 TS 内核迁移债且 TS:Rust < 0.65:1', () => {
    const tsFiles = walkFiles(path.join(root, 'src/kernel'), ['.ts']);
    const rsFiles = walkFiles(path.join(root, 'crates/chem-core/src'), ['.rs']);
    let tsLoc = 0;
    let rsLoc = 0;
    const oversized: string[] = [];
    for (const f of tsFiles) {
      const n = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
      tsLoc += n;
      if (n > 3000) oversized.push(`${path.basename(f)}(${n})`);
    }
    for (const f of rsFiles) {
      rsLoc += fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
    }
    const ratio = tsLoc / Math.max(1, rsLoc);
    if (oversized.length > 0) {
      throw new Error(`Oversized TS kernel files remain: ${oversized.join(', ')}`);
    }
    if (ratio >= 0.65) {
      throw new Error(`Expected TS:Rust < 0.65, got ${ratio.toFixed(2)} (${tsLoc}/${rsLoc})`);
    }
    return `TS=${tsLoc} | Rust=${rsLoc} | ratio=${ratio.toFixed(2)}:1 | oversized=0`;
  });

  // 2. All 5 migrated kernel files under tightened caps & delegate to WASM bridges
  check('v1.6.3: 五大迁移内核均收敛至新上限并委托纯 Rust WASM 桥接', () => {
    const caps: Array<[string, number, string]> = [
      ['src/kernel/propertyReactivityEngine.ts', 700, 'reactionPipelineWasm'],
      ['src/kernel/productGraphRewriter.ts', 500, 'reactionPipelineWasm'],
      ['src/kernel/inorganicGeneralRules.ts', 250, 'reactionPipelineWasm'],
      ['src/kernel/stage2Verification.ts', 2600, 'stage2ScorerWasm'],
      ['src/kernel/universalReactionSandbox.ts', 2200, 'sandboxCoreWasm'],
    ];
    const summary: string[] = [];
    for (const [rel, cap, bridge] of caps) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      const loc = src.split(/\r?\n/).length;
      if (loc > cap) throw new Error(`${rel} exceeded cap: ${loc} > ${cap}`);
      if (!src.includes(bridge)) throw new Error(`${rel} missing bridge import: ${bridge}`);
      summary.push(`${path.basename(rel)}=${loc}/${cap}`);
    }
    return summary.join(' | ');
  });

  // 3. Pure-Rust sandbox_core WASM exports
  check('v1.6.3: sandbox_core 纯 Rust WASM 核心通道与守恒校验', () => {
    const cond = sandboxNormalizeConditionsWasmSync({
      tempK: 99999,
      pressureBar: 0,
      equiv: 0,
      wavelengthNm: 365,
    });
    if (!cond || cond.lightMode !== 'uva' || cond.tempK !== 9999 || cond.equiv !== 1) {
      throw new Error(`Unexpected normalized cond: ${JSON.stringify(cond)}`);
    }
    const h2 = parseSmilesWasmSync('[H][H]', 'h2', false)!;
    const o2 = parseSmilesWasmSync('O=O', 'o2', false)!;
    const h2o = parseSmilesWasmSync('O', 'h2o', false)!;
    const bal = sandboxCheckEdgeConservationWasmSync([h2, o2], [h2o], [2, 1], [2]);
    if (!bal?.ok) throw new Error(`Expected balanced 2H2+O2->2H2O, got ${JSON.stringify(bal)}`);

    const si = mkNode('si', '硅', '[Si]');
    const hf = mkNode('hf', '氢氟酸', 'F');
    const passiv = sandboxCheckSurfacePassivationWasmSync([si, hf], { ...cond, tempK: 298.15, solvent: 'dmso' });
    if (!passiv || passiv.matched || !passiv.safetyWarning?.includes('DMSO')) {
      throw new Error(`Unexpected passivation result: ${JSON.stringify(passiv)}`);
    }

    const n2 = mkNode('n2', '氮气', 'N#N');
    const h2n = mkNode('h2n', '氢气', '[H][H]');
    const fe = mkNode('fe', '铁', '[Fe]');
    const haber = sandboxTryHaberBoschWasmSync([n2, h2n, fe], { ...cond, tempK: 723.15, pressureBar: 150 });
    if (!haber?.matched || haber.newEdges[0]?.productCoeffs?.[0] !== 2) {
      throw new Error(`Unexpected Haber-Bosch result: ${JSON.stringify(haber)}`);
    }

    const ts = mkNode('ts', '二甲基硫代亚磺酸酯', 'CS(=O)SC');
    const naoh = mkNode('naoh', '氢氧化钠', '[Na+].[OH-]');
    const tsRes = sandboxTryThiosulfinateWasmSync([ts, naoh], { ...cond, tempK: 298.15, solvent: 'water' });
    if (!tsRes?.matched || tsRes.newEdges[0]?.reactantCoeffs?.[0] !== 3) {
      throw new Error(`Unexpected thiosulfinate result: ${JSON.stringify(tsRes)}`);
    }

    const bf3 = mkNode('bf3', '三氟化硼', 'FB(F)F');
    const nh3 = mkNode('nh3', '氨', 'N');
    const lewis = sandboxTryLewisAdductWasmSync([bf3, nh3], { ...cond, tempK: 298.15, solvent: 'dcm' });
    if (!lewis?.matched || !lewis.dativeBondHint) {
      throw new Error(`Unexpected Lewis adduct result: ${JSON.stringify(lewis)}`);
    }
    return 'cond/balance/passiv/haber/thiosulfinate/lewis all OK';
  });

  // 4. Pure-Rust stage2_scorer WASM exports
  check('v1.6.3: stage2_scorer 纯 Rust 校验与置信度校准导出', () => {
    const ch4 = parseSmilesWasmSync('C', 'ch4', false)!;
    const o2 = parseSmilesWasmSync('O=O', 'o2', false)!;
    const co2 = parseSmilesWasmSync('O=C=O', 'co2', false)!;
    const h2o = parseSmilesWasmSync('O', 'h2o', false)!;
    const bal = stage2CheckAtomBalanceWasmSync([ch4, o2], [co2, h2o], [1, 2], [1, 2]);
    if (!bal?.balanced) throw new Error(`Expected CH4+2O2 balanced, got ${JSON.stringify(bal)}`);

    const bad = stage2ValidateMlSmilesHardWasmSync('C1CC(CC');
    if (bad?.ok !== false) throw new Error(`Expected invalid SMILES rejected, got ${JSON.stringify(bad)}`);

    const conf = stage2CalibrateConfidenceWasmSync({
      rawScore: 0.9,
      atomConserved: true,
      suspiciousByproduct: false,
      deltaGKjMol: -80,
      isRuleMatch: true,
      mode: 'verify',
    });
    if (conf === null || conf <= 0.5 || conf > 0.999) {
      throw new Error(`Unexpected calibrated confidence: ${conf}`);
    }

    const eq = stage2FormatGemEqWasmSync('2.0 H2(g) + 1.0 O2(g) -> 2.0 H2O(l)');
    if (!eq || eq.includes('.0')) throw new Error(`Unexpected formatted equation: ${eq}`);
    return `bal=ok | badSmiles=rejected | conf=${conf.toFixed(3)} | eq=${eq}`;
  });

  // 5. Pure-Rust inorganic_general exact high-stoichiometry balancing
  check('v1.6.3: inorganic_general 纯 Rust 高系数有理数配平（As2S3 + 28 HNO3）', () => {
    const as2s3: ChemGraph = {
      id: 'as2s3',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 33, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: null },
        { id: 2, atomic_num: 33, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [80, 0], pos_3d: null },
        { id: 3, atomic_num: 16, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [40, -30], pos_3d: null },
        { id: 4, atomic_num: 16, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [40, 30], pos_3d: null },
        { id: 5, atomic_num: 16, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [110, 0], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 3, order: 1, stereo: 'None' },
        { id: 2, from: 3, to: 2, order: 1, stereo: 'None' },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' },
        { id: 4, from: 4, to: 2, order: 1, stereo: 'None' },
        { id: 5, from: 2, to: 5, order: 1, stereo: 'None' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    };
    const hno3 = mkNode('hno3', '浓硝酸', 'O=[N+]([O-])O');
    const r = deduceGeneralInorganicAndOrganicRules(
      [{ id: 'as2s3', title: '三硫化二砷', x: 0, y: 0, notes: '', graph: as2s3 }, hno3],
      { equiv: 1, solvent: 'water', tempK: 350, pressureBar: 1, lightMode: 'dark' }
    );
    if (!r?.matched || !r.newEdges[0]?.reactantCoeffs?.includes(28)) {
      throw new Error(`Expected As2S3 + 28 HNO3 exact coeffs, got ${JSON.stringify(r?.newEdges[0]?.reactantCoeffs)}`);
    }
    return `coeffs=${r.newEdges[0].reactantCoeffs.join(':')}`;
  });

  // 6. AGENTS.md §1.3: strong oxidizing acid mixes always recommend neat (never dcm)
  check('v1.6.3: 强氧化酸混液推荐溶剂锁定 neat（严禁 DCM）', () => {
    const h2so4 = mkNode('h2so4', '浓硫酸', 'OS(=O)(=O)O');
    const h2o2 = mkNode('h2o2', '过氧化氢', 'OO');
    const rec = recommendOptimalSolvent([h2so4, h2o2], 298.15, 1.0);
    if (rec.solvent !== 'neat' || rec.solvent === ('dcm' as string)) {
      throw new Error(`Expected neat for piranha mix, got ${JSON.stringify(rec)}`);
    }
    return `solvent=${rec.solvent} | avoid=${rec.avoidSolvents.join(',')}`;
  });

  // 7. Polymer SRU `*` anchors must NEVER be misclassified as nuclear/subatomic particles
  check('v1.6.3: 聚合物 * 锚点不误判为核粒子/红框（isSubatomicParticleAtom 统一口径）', () => {
    const pe = parseSmilesWasmSync('*CC*', 'pe-sru', false);
    if (!pe) throw new Error('Failed to parse polyethylene SRU *CC*');
    if (isPureNuclideOrParticleGraph(pe)) {
      throw new Error('Polyethylene SRU *CC* must NOT be classified as pure nuclide/particle');
    }
    const electron: ChemGraph = {
      id: 'e-minus',
      revision: 1,
      atoms: [{ id: 1, atomic_num: 0, formal_charge: -1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: null, r_group_label: 'e⁻' }],
      bonds: [],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    };
    if (!isPureNuclideOrParticleGraph(electron)) {
      throw new Error('Subatomic electron e⁻ must be classified as pure nuclide/particle');
    }
    const checkedFiles = [
      'src/canvas/InfiniteCanvas.tsx',
      'src/services/cardNaming.ts',
      'src/canvas/canvasAutoLayout.ts',
      'src/canvas/canvasViewportHelpers.ts',
      'src/kernel/iupacEngine.ts',
      'src/editor2d/superatomDisplay.ts',
      'src/kernel/nuclearChemEngine.ts',
    ];
    for (const rel of checkedFiles) {
      const txt = fs.readFileSync(path.join(root, rel), 'utf8');
      if (!txt.includes('isSubatomicParticleAtom')) {
        throw new Error(`${rel} must use isSubatomicParticleAtom`);
      }
      if (rel === 'src/canvas/InfiniteCanvas.tsx') {
        if (txt.includes('!node.graph.atoms.some((a) => a.atomic_num <= 0)')) {
          throw new Error(`${rel} isRadicalNode must use isSubatomicParticleAtom`);
        }
      } else if (/atomic_num\s*<=\s*0/.test(txt)) {
        throw new Error(`${rel} still contains raw atomic_num <= 0 check`);
      }
    }
    return `PE=non-nuclear | e⁻=nuclear | ${checkedFiles.length}/7 files clean`;
  });

  // 8. StoichBar (实验 Tab) narrow-mode adaptive width & height layout
  check('v1.6.3: 实验页签窄栏自适应（无横向滚动条、等当量单行、底部 SOP 自适应填充）', () => {
    const src = fs.readFileSync(path.join(root, 'src/canvas/StoichBar.tsx'), 'utf8');
    if (src.includes("isNarrow ? 'px-2 py-2 flex flex-col items-stretch gap-1.5 overflow-x-auto'")) {
      throw new Error('StoichBar narrow step card must not use overflow-x-auto');
    }
    if (!src.includes('overflow-x-hidden') || !src.includes('whitespace-nowrap')) {
      throw new Error('StoichBar must apply overflow-x-hidden and whitespace-nowrap for narrow layout');
    }
    if (/showCompactFooter[\s\S]{0,120}!isNarrow/.test(src)) {
      throw new Error('StoichBar must not suppress bottom SOP section in narrow mode via !isNarrow');
    }
    if (!src.includes('autoShowSop') || !src.includes('effectiveShowSop')) {
      throw new Error('StoichBar must auto-expand SOP summary when height permits');
    }
    return 'narrow=2-row+no-hscroll | limit=nowrap | bottom=autoShowSop';
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nV163_ARCH_SUITE: ${results.length - failed.length}/${results.length} PASS`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
